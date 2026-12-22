import { useState } from 'react';
import type { Item, ItemBonus, ItemLocation } from '@shared/items';
import {
  BODY_ZONES,
  containerFuellungAnzeige,
  haltbarkeitPct,
  isPairedZone,
  itemsInContainer,
  mitPatch,
  reorderItems,
  zoneRs,
  zoneView,
  itemNotizGesamt,
} from '@shared/items';
import type { BodyZone } from '@shared/items';
import type { EquipmentPreset, EquipmentPresetItem } from '@shared/equipmentPresets';
import { applyEquipmentPreset, equipmentPresetItemsFromWorn, missingPresetItems } from '@shared/equipmentPresets';
import type { AttrCode, BaseValueKey, ResourceKey } from '@shared/types';
import { ATTR_LABELS, BASE_VALUE_LABELS, RESOURCE_LABELS } from '@shared/types';
import type { SpecialEnergyCatalogRow, TalentCatalogRow } from '../components/charSheet';
import { useAuth } from '../App';
import { BogenItemDialog } from '../components/BogenItemDialog';
import type { BogenItemZustand } from '../components/BogenItemDialog';
import { bonusLabel } from '../components/bonusLabel';
import { ConfirmDeleteButton } from '../components/ConfirmDeleteButton';
import { AlwaysEditable, useDialogeOffen } from '../components/displayMode';
import { FeldDialog } from '../components/FeldDialog';
import { TextInput } from '../components/inputs';
import type { Row } from '../components/inputs';
import { TraglastPanel } from '../components/TraglastPanel';
import { useChar } from '../pages/Character';

// Ausrüstung (Cluster 5b): verfolgt, WAS der Charakter trägt — nicht das Inventar
// gespiegelt. Körperzonen zeigen getragene Ausrüstung; Schnellzugriff-Behälter
// (Gürtel) zeigen ihren Inhalt direkt in der Zone. Dazu eine „nicht getragen"-
// Bank zum Umrüsten und die Stauraum-Behälter als Ablage. Reine Waren landen im
// Inventar (Behälter-Inhalt); hierher zieht man Gerät.
//
// Ziehen geht auch im Nur-Lesen-Modus (Umrüsten ist eine schnelle Spielaktion);
// alles Weitere läuft über Dialoge, der Reiter kennt keinen Bearbeiten-Modus.

const kg = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 3 });

interface DropTarget {
  location: ItemLocation;
  zone?: string;
  containerUid?: string;
  // Nur an einer seitengetrennten Zone gesetzt: Ziel ist der schmale "↔ beide"-
  // Streifen der Zelle, nicht die Zelle selbst (siehe moveTo).
  beidseitig?: boolean;
}
const dropKey = (t: DropTarget) => `${t.location}:${t.zone ?? ''}:${t.containerUid ?? ''}:${t.beidseitig ? 'both' : ''}`;

export default function AusruestungTab() {
  const { charId, groupId, data, update, moveItem, catalogs, stats } = useChar();
  const { user } = useAuth();
  const kannAnlegen = useDialogeOffen();
  const items = data.items;
  const byUid = new Map(items.map((it) => [it.uid, it]));
  const [over, setOver] = useState<string | null>(null);
  const [itemDlg, setItemDlg] = useState<BogenItemZustand>(null);
  const [naturOffen, setNaturOffen] = useState(false);
  const setItems = (next: Item[]) => update('items', next);
  const patchItem = (uid: string, patch: Partial<Item>) => setItems(mitPatch(items, uid, patch));
  // Ausrüstungs-Sets: Anwenden ist ein
  // reiner Client-Vorgang auf `items` (kein eigener Endpunkt) — die Sets
  // selbst speichern über ihre eigene, ganze-Liste-ersetzende Route, wie
  // itemCategories. Index-basierte Mutation statt uid, wie GeldPanel es für
  // Beutel schon hält: mehrere neu angelegte, noch ungespeicherte Sets tragen
  // alle id 0, der Index bleibt trotzdem eindeutig.
  const presets = data.equipmentPresets;
  const setPresets = (next: EquipmentPreset[]) => update('equipmentPresets', next);
  const setPreset = (i: number, patch: Partial<EquipmentPreset>) =>
    setPresets(presets.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const addPreset = () => setPresets([...presets, { id: 0, name: 'Neues Set', items: equipmentPresetItemsFromWorn(items) }]);
  const resavePreset = (i: number) => setPreset(i, { items: equipmentPresetItemsFromWorn(items) });
  const removePreset = (i: number) => setPresets(presets.filter((_, j) => j !== i));

  const [presetFlyoutOpen, setPresetFlyoutOpen] = useState(false);
  // Hinweis vor dem Anwenden: steht
  // nur, solange mindestens ein Preset-Eintrag keine passende uid im
  // aktuellen Bestand findet (Item gelöscht oder weggezogen).
  const [pendingApply, setPendingApply] = useState<{ preset: EquipmentPreset; missing: EquipmentPresetItem[] } | null>(null);
  const doApplyPreset = (preset: EquipmentPreset) => {
    setItems(applyEquipmentPreset(items, preset));
    setPendingApply(null);
    setPresetFlyoutOpen(false);
  };
  // Anwenden/Umbenennen/Neu-speichern/Löschen: siehe das Flyout unten.
  const requestApplyPreset = (preset: EquipmentPreset) => {
    const missing = missingPresetItems(items, preset);
    if (missing.length > 0) setPendingApply({ preset, missing });
    else doApplyPreset(preset);
  };

  const ancestors = (uid: string): Set<string> => {
    const seen = new Set<string>();
    let cur = byUid.get(uid);
    while (cur && cur.location === 'behaelter' && cur.containerUid) {
      if (seen.has(cur.containerUid)) break;
      seen.add(cur.containerUid);
      cur = byUid.get(cur.containerUid);
    }
    return seen;
  };
  const allowed = (uid: string, t: DropTarget): boolean => {
    if (t.location === 'behaelter' && t.containerUid) {
      if (t.containerUid === uid) return false;
      if (ancestors(t.containerUid).has(uid)) return false;
    }
    return true;
  };
  const locationPatch = (t: DropTarget): Partial<Item> => {
    const zone = t.location === 'getragen' ? t.zone ?? '' : '';
    // „Beidseitig" wird ausschließlich durchs Ziehen auf den "↔ beide"-Streifen
    // gesetzt (t.beidseitig) — jedes andere Ziel, auch die normale Zellfläche
    // derselben seitengetrennten Zone, löscht es wieder. Kein Bewahren mehr.
    const beidseitig = t.location === 'getragen' && isPairedZone(zone) ? !!t.beidseitig : false;
    return {
      location: t.location,
      zone,
      beidseitig,
      containerUid: t.location === 'behaelter' ? t.containerUid ?? '' : '',
    };
  };
  const moveTo = (uid: string, t: DropTarget) => {
    if (!allowed(uid, t)) return;
    patchItem(uid, locationPatch(t));
  };
  // Wie moveTo, aber zusätzlich VOR ein bestimmtes Geschwister-Item gesetzt —
  // reines Umsortieren INNERHALB derselben Zone/desselben Behälters, wenn t
  // ohnehin schon die aktuelle Lage des Ziel-Items beschreibt (siehe chip()
  // Aufrufe unten, die als t immer die eigene Zone/den eigenen Behälter
  // mitgeben). Auf ein fremdes Ziel gezogen wandert das Item trotzdem dorthin,
  // landet nur zusätzlich an der Position des Zielitems statt am alten Platz.
  const moveBefore = (uid: string, t: DropTarget, beforeUid: string) => {
    if (!allowed(uid, t)) return;
    const patch = locationPatch(t);
    setItems(reorderItems(items, uid, beforeUid).map((it) => (it.uid === uid ? { ...it, ...patch } : it)));
  };

  // Zieh-Bereich. stopPropagation ist wichtig: der Schnellzugriff-Behälter liegt
  // IN einer Körperzone — ohne das würde ein Wurf in den Behälter auch bei der
  // Zone ankommen und dort landen. Ziehen ist auch im Nur-Lesen-Modus erlaubt.
  const dropProps = (t: DropTarget) => {
    const key = dropKey(t);
    return {
      className: `drop-zone${over === key ? ' over' : ''}`,
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (over !== key) setOver(key);
      },
      onDragLeave: () => setOver((o) => (o === key ? null : o)),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(null);
        const uid = e.dataTransfer.getData('text/plain');
        if (uid) moveTo(uid, t);
      },
    };
  };

  // Wurf-Ziel auf einem einzelnen Chip statt einer ganzen Zone: setzt das
  // gezogene Item direkt VOR dieses Chip-Item (reines Umsortieren, siehe
  // moveBefore). stopPropagation ist hier ebenso nötig — sonst gewinnt die
  // umschließende Zone und es wird nur verschoben, nicht sortiert.
  const reorderDropProps = (t: DropTarget, beforeUid: string) => {
    const key = `${dropKey(t)}::vor:${beforeUid}`;
    return {
      className: over === key ? ' item-chip-drop-before' : '',
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (over !== key) setOver(key);
      },
      onDragLeave: () => setOver((o) => (o === key ? null : o)),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(null);
        const uid = e.dataTransfer.getData('text/plain');
        if (uid) moveBefore(uid, t, beforeUid);
      },
    };
  };

  // Schnellzugriff-Behälter (Gürtel, Bandelier): Fach-Kapazität war bisher nur
  // gespeichert, nirgends angezeigt — anders als Stauraum-Behälter (siehe die
  // "Behälter (Stauraum)"-Sektion unten) zeigte hier nichts, wie voll er ist.
  // Wie bei Stauraum ist das rein informativ (`over` nur eine Warnfarbe) —
  // ein Behälter darf auch hier über Kapazität gestopft werden (Spieler-
  // Entscheidung, siehe TODO.md „capacity/overfill checking stays location-
  // independent"), kein hartes Limit fürs Ziehen.
  const quickCap = (it: Item) => {
    if (it.kapazitaet <= 0) return null;
    const stueck = it.kapazitaetArt === 'stueck';
    const fuell = containerFuellungAnzeige(items, it);
    const voll = fuell > it.kapazitaet;
    return (
      <span className={`container-cap quick-cap${voll ? ' over' : ''}`}>
        {stueck ? fuell : kg(fuell)} / {stueck ? it.kapazitaet : kg(it.kapazitaet)} {stueck ? 'Stück' : 'kg'}
      </span>
    );
  };

  // ctx: die Zone/der Behälter, in dem dieser Chip gerade selbst liegt — dient
  // als Wurf-Ziel fürs Umsortieren (siehe reorderDropProps), muss also mit dem
  // dropProps-Aufruf des umschließenden Bereichs übereinstimmen.
  const chip = (it: Item, ctx: DropTarget) => (
    <ItemChip
      key={it.uid}
      item={it}
      onEdit={() => setItemDlg({ uid: it.uid })}
      bonusTitle={it.bonusse.length > 0 ? it.bonusse.map((b) => bonusLabel(b, catalogs.talents, catalogs.specialEnergies)).join(', ') : ''}
      isGm={user.isGm}
      reorderDrop={reorderDropProps(ctx, it.uid)}
    >
      {it.istBehaelter && it.containerArt === 'quick' && (
        <div className="quick-contents">
          {quickCap(it)}
          <div {...dropProps({ location: 'behaelter', containerUid: it.uid })}>
            {itemsInContainer(items, it.uid).map((x) => chip(x, { location: 'behaelter', containerUid: it.uid }))}
            {itemsInContainer(items, it.uid).length === 0 && <span className="zone-empty">leer — hierher ziehen</span>}
          </div>
        </div>
      )}
    </ItemChip>
  );

  // Natürlicher Rüstungsschutz je Zone (pro Bogen). Der Wert einer Zone und der Hand-Bonus aufs
  // Raufen nehmen jeweils den höchsten Wert aus getragenem Stück und natürlichem Schutz.
  const natural = data.naturalArmor ?? {};
  const setNatural = (werte: Row) => {
    const next = { ...natural };
    for (const [zone, v] of Object.entries(werte)) {
      if (Number(v) > 0) next[zone as BodyZone] = Number(v);
      else delete next[zone as BodyZone];
    }
    update('naturalArmor', next);
  };

  const bench = items.filter((it) => it.location === 'bench');
  const storageConts = items.filter((it) => it.istBehaelter && it.containerArt === 'storage');
  const wornNoZone = items.filter((it) => it.location === 'getragen' && !BODY_ZONES.includes(it.zone as never));
  return (
    <>
      <TraglastPanel />

      {/* Am Körper — Körperzonen */}
      <div className="panel">
        <div className="subhead-row equip-preset-anchor">
          <h3>Am Körper</h3>
          <span>
            {kannAnlegen && (
              <button
                className="small"
                title="Natürlicher Rüstungsschutz je Körperstelle (Schuppen, Fell, Panzer …)"
                onClick={() => setNaturOffen(true)}
              >
                Natürliche Rüstung
              </button>
            )}
            <button
              className="small"
              onClick={() => {
                setPresetFlyoutOpen((o) => !o);
                setPendingApply(null);
              }}
            >
              Sets{presets.length > 0 ? ` (${presets.length})` : ''}
            </button>
          </span>
          {presetFlyoutOpen && (
            <div className="equip-preset-flyout">
              {pendingApply ? (
                <>
                  <div className="muted">
                    Nicht im Inventar: {pendingApply.missing.map((m) => m.itemName || '(ohne Name)').join(', ')} — werden übersprungen.
                  </div>
                  <div className="equip-preset-row">
                    <button className="small" onClick={() => doApplyPreset(pendingApply.preset)}>
                      Trotzdem anwenden
                    </button>
                    <button className="small" onClick={() => setPendingApply(null)}>
                      Abbrechen
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {presets.length === 0 && <p className="muted">Noch kein Set gespeichert.</p>}
                  {presets.map((preset, i) => (
                    <div className="equip-preset-row" key={preset.id || `neu-${i}`}>
                      <AlwaysEditable>
                        <TextInput value={preset.name} onChange={(v) => setPreset(i, { name: v })} />
                      </AlwaysEditable>
                      <button className="small" title="Dieses Set anziehen" onClick={() => requestApplyPreset(preset)}>
                        Anwenden
                      </button>
                      {kannAnlegen && (
                        <>
                          {/* Two clicks: it sits next to „Anwenden" and replaces the set for good. */}
                          <ConfirmDeleteButton
                            title="Set mit den aktuell getragenen Gegenständen überschreiben (zweimal klicken)"
                            onConfirm={() => resavePreset(i)}
                          >
                            Neu speichern
                          </ConfirmDeleteButton>
                          <ConfirmDeleteButton onConfirm={() => removePreset(i)} title="Set löschen" />
                        </>
                      )}
                    </div>
                  ))}
                  {kannAnlegen && (
                    <button className="small add-row" onClick={addPreset}>
                      + Set aus aktuellem Zustand
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        <div className="zone-grid">
          {BODY_ZONES.map((z) => {
            // zoneView: die hier abgelegten Gegenstände PLUS die beidseitig
            // getragenen der Gegenseite (gespiegelt). Ein Datensatz, zwei Zellen.
            const zi = zoneView(items, z);
            const bothProps = dropProps({ location: 'getragen', zone: z, beidseitig: true });
            return (
              <div className="zone-cell" key={z}>
                <div className="zone-name">
                  <span>{z}</span>
                  <ZoneRs items={zi} rs={zoneRs(items, z, natural)} natural={natural[z] ?? 0} isGm={user.isGm} />
                </div>
                <div {...dropProps({ location: 'getragen', zone: z })}>
                  {zi.map((it) => chip(it, { location: 'getragen', zone: z }))}
                  {zi.length === 0 && <span className="zone-empty">—</span>}
                </div>
                {(natural[z] ?? 0) > 0 && (
                  <div
                    className="zone-natural"
                    title="Natürlicher Rüstungsschutz an dieser Stelle (Schuppen, Fell, Panzer …). Zählt wie ein getragenes Stück: es gilt der höchste Wert, nichts wird summiert."
                  >
                    Natürliche Rüstung
                    <span className="static-value static-num">{natural[z]}</span>
                  </div>
                )}
                {isPairedZone(z) && (
                  <div
                    {...bothProps}
                    className={`zone-both-strip ${bothProps.className}`}
                    title="Hierher ziehen: beidseitig getragen (erscheint gespiegelt auf der Gegenseite)"
                  >
                    ↔ beide
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {wornNoZone.length > 0 && (
          <div className="zone-cell" style={{ marginTop: 10 }}>
            <div className="zone-name">Getragen, ohne Zone</div>
            <div {...dropProps({ location: 'getragen', zone: '' })}>
              {wornNoZone.map((it) => chip(it, { location: 'getragen', zone: '' }))}
            </div>
          </div>
        )}
      </div>

      {/* Nicht getragen — Bank zum Umrüsten */}
      <div className="panel">
        <h3>Nicht getragen</h3>
        <div {...dropProps({ location: 'bench' })}>
          {bench.map((it) => chip(it, { location: 'bench' }))}
          {bench.length === 0 && <span className="zone-empty">—</span>}
        </div>
        {kannAnlegen && (
          <div className="inv-add-trigger">
            <button className="small" onClick={() => setItemDlg({ neu: { location: 'bench' }, mode: 'ausruestung' })}>
              + Gegenstand
            </button>
          </div>
        )}
      </div>

      {/* Behälter (Stauraum): Ablage — hierher gezogen landet der Inhalt im Inventar.
          Angelegt und befüllt werden Stauraum-Behälter im Inventar-Reiter. */}
      <div className="panel">
        <h3>Behälter (Stauraum)</h3>
        {storageConts.length === 0 && (
          <p className="muted">Noch keine Stauraum-Behälter. Lege sie im Inventar-Reiter an; ihr Inhalt befindet sich dort.</p>
        )}
        <div className="container-grid">
          {storageConts.map((c) => {
            const inside = itemsInContainer(items, c.uid);
            const stueck = c.kapazitaetArt === 'stueck';
            // Bei Gewicht-Behältern zählt das effektive (reduzierte) Gewicht gegen
            // das Fassungsvermögen, bei Stück-Behältern die Stückzahl des Inhalts.
            const fuell = containerFuellungAnzeige(items, c);
            const voll = c.kapazitaet > 0 && fuell > c.kapazitaet;
            return (
              <div className="container-panel" key={c.uid}>
                <div className="container-head">
                  <span className="container-name">{c.name || '(ohne Name)'}</span>
                  <span className={`container-cap${voll ? ' over' : ''}`}>
                    {inside.length} · {stueck ? fuell : kg(fuell)}
                    {c.kapazitaet > 0 ? ` / ${stueck ? c.kapazitaet : kg(c.kapazitaet)}` : ''} {stueck ? 'Stück' : 'kg'}
                    {!stueck && c.gewichtsreduktion > 0 && <span className="muted"> · −{c.gewichtsreduktion}%</span>}
                  </span>
                </div>
                <div {...dropProps({ location: 'behaelter', containerUid: c.uid })}>
                  <span className="zone-empty">Inhalt im Inventar · hierher ziehen zum Verstauen</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <BogenItemDialog zustand={itemDlg} onClose={() => setItemDlg(null)} />
      {naturOffen && (
        <FeldDialog
          titel="Natürliche Rüstung"
          felder={BODY_ZONES.map((z) => ({ key: z, label: z, zahl: true, min: 0, max: 999 }))}
          wert={Object.fromEntries(BODY_ZONES.map((z) => [z, natural[z] ?? 0]))}
          onClose={() => setNaturOffen(false)}
          onSave={setNatural}
        />
      )}
    </>
  );
}

interface ReorderDropProps {
  className: string;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
}

function ItemChip({
  item,
  onEdit,
  bonusTitle,
  isGm,
  reorderDrop,
  children,
}: {
  item: Item;
  /** Öffnet AddItemDialog im Bearbeiten-Modus — Name/kg/RS/Haltbarkeit/Behälter/Notiz/Boni, plus Duplizieren/Löschen im Fuß. Auch im Nur-Lesen-Modus, wie Ziehen. */
  onEdit: () => void;
  /** Zusammenfassung der Boni fürs Tooltip, '' wenn keine — steuert den Marker. */
  bonusTitle: string;
  /** Hidden/revealable Ausrüstung stats (TODO.md): die SL sieht auf dem Chip
   * die echte Zahl (mit Verborgen-Marker) statt „???" — sie hat sie ja selbst
   * eingetragen und muss sie nicht erst im Dialog nachsehen. Nur ein Nicht-SL
   * sieht „???"; für den ist die Zahl serverseitig ohnehin nie angekommen. */
  isGm: boolean;
  /** Macht den Chip selbst zum Wurf-Ziel: ein darauf gezogenes Item wird VOR
   * dieses hier einsortiert, statt nur in dieselbe Zone/denselben Behälter zu
   * wandern (reines Umsortieren, siehe reorderDropProps in AusruestungTab). */
  reorderDrop: ReorderDropProps;
  children?: React.ReactNode;
}) {
  // Der Rüstungsschutz steht nicht mehr am Chip, sondern als höchster Wert im Kopf der Zone
  // (siehe ZoneRs). Hier bleibt er im Tooltip, damit auch abgelegte Stücke ihn zeigen.
  const rsTitle = item.rsVerborgen
    ? isGm
      ? `RS ${item.rs} (für Spieler verborgen)`
      : 'RS ???'
    : item.rs > 0
      ? `RS ${item.rs}`
      : '';
  const notizText = itemNotizGesamt(item);
  return (
    <span className="chip-wrap">
      <span
        className={`item-chip${item.istBehaelter ? ' is-container' : ''}${reorderDrop.className}`}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', item.uid);
        }}
        onDragOver={reorderDrop.onDragOver}
        onDragLeave={reorderDrop.onDragLeave}
        onDrop={reorderDrop.onDrop}
        onClick={onEdit}
        title={`Klicken zum Bearbeiten, Ziehen zum Verschieben/Sortieren${rsTitle ? ` — ${rsTitle}` : ''}${notizText ? ` — ${notizText}` : ''}`}
      >
        <span className="chip-name">{item.name || '(ohne Name)'}</span>
        {item.anzahl !== 1 && <span className="chip-mult"> ×{item.anzahl}</span>}
        {bonusTitle && (
          <span className="chip-bonus" title={`Boni beim Tragen: ${bonusTitle}`}> ✦</span>
        )}
        {item.haltbarkeitVerborgen ? (
          isGm ? (
            (() => {
              const pct = haltbarkeitPct(item);
              return (
                <span className="chip-haltbarkeit chip-verborgen" title="Haltbarkeit — für Spieler noch als „???“ verborgen">
                  {' '}
                  🔒{pct === null ? '—' : `${pct}%`}
                </span>
              );
            })()
          ) : (
            <span className="chip-haltbarkeit chip-verborgen" title="Haltbarkeit — von der Spielleitung noch nicht aufgedeckt"> ???</span>
          )
        ) : (
          (() => {
            const pct = haltbarkeitPct(item);
            if (pct === null) return null;
            return (
              <span className={`chip-haltbarkeit${pct <= 25 ? ' chip-haltbarkeit--low' : ''}`} title="Haltbarkeit">
                {' '}
                {pct}%
              </span>
            );
          })()
        )}
        {item.ladungMax > 0 && (
          <span
            className={`item-ladung${item.ladungAktuell / item.ladungMax <= 0.25 ? ' item-ladung--low' : ''}`}
            title="Ladung"
          >
            {' '}
            ⚡{item.ladungAktuell}/{item.ladungMax}
          </span>
        )}
        {item.beidseitig && (
          <span className="chip-both" title="Beidseitig getragen — dasselbe Stück erscheint auf beiden Seiten"> ⇄</span>
        )}
      </span>
      {children}
    </span>
  );
}

/**
 * Der höchste Rüstungsschutz einer Körperzone, im Kopf der Kachel: getragene Stücke dort und
 * der natürliche Wert zählen gleich, nichts wird summiert. Ein noch verdecktes Stück
 * (Hidden/revealable Ausrüstung stats) darf die Zahl nicht verraten: für Spieler steht dann
 * „RS ???", die Spielleitung sieht den echten Wert mit Schloss.
 */
function ZoneRs({ items, rs, natural, isGm }: { items: Item[]; rs: number; natural: number; isGm: boolean }) {
  const verborgen = items.some((it) => it.rsVerborgen);
  if (verborgen) {
    return isGm ? (
      <span className="zone-rs chip-verborgen" title="Höchster Rüstungsschutz dieser Zone. Ein Stück darin ist für Spieler noch verborgen.">
        🔒RS {rs}
      </span>
    ) : (
      <span className="zone-rs chip-verborgen" title="Ein Stück in dieser Zone hat einen von der Spielleitung noch nicht aufgedeckten Rüstungsschutz.">
        RS ???
      </span>
    );
  }
  if (rs <= 0) return null;
  const vonNatur = natural > 0 && natural >= rs;
  return (
    <span className="zone-rs" title={`Höchster Rüstungsschutz dieser Zone${vonNatur ? ' (natürlich)' : ''}`}>
      RS {rs}
    </span>
  );
}
