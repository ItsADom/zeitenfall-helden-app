import { Fragment, useState } from 'react';
import type { Ability, Attributes } from '@shared/abilities';
import { ABILITY_FORTSCHRITT_MAX, abilityGrade, abilityGradeLabel, groupAbilities } from '@shared/abilities';
import type { StatBoni } from '@shared/items';
import { elementKostenBoni, elementKostenBonusKey, elementProbeBonus, elementProbeBonusKey } from '@shared/items';
import { probeExprHasWeaponTerm, probeExprZahl, signaturErleichterung } from '@shared/rules';
import { RESOURCE_KEYS } from '@shared/types';
import type { ResourceKey } from '@shared/types';
import { AbilityEditDialog } from '../components/AbilityEditDialog';
import { BonusWert } from '../components/BonusWert';
import { AlwaysEditable, useDisplayMode } from '../components/displayMode';
import AbilityWeaponRollButton from '../components/dice/AbilityWeaponRollButton';
import ProbeRollButton from '../components/dice/ProbeRollButton';
import { FavPin } from '../components/FavPin';
import { Field, NumInput } from '../components/inputs';
import { CollapsedText } from '../components/notes';
import { usePersistedState } from '../components/persist';
import { useChar } from '../pages/Character';

// Kürzel wie in der Charakterbogen-Seitenleiste (CharacterSidebar.tsx RES_ABBR).
const RES_ABBR: Record<ResourceKey, string> = { le: 'LP', aus: 'AUS', ase: 'ASP' };

// Gemeinsame Ansicht für die Reiter „Zauber" und „Fähigkeiten" auf die eine
// Stammliste (data.abilities). Bearbeitet wird direkt hier: „+ Zauber" bzw.
// „+ Fähigkeit" und ein Klick auf eine Zeile öffnen AbilityEditDialog, auch
// im Nur-Lesen-Modus (wie AddItemDialog im Inventar): ein Dialog mit
// Speichern ändert nichts im Vorbeigehen, und dort dient er zugleich als
// Detailansicht. Nur Verwaltung (inspect) und Druck öffnen ihn nicht. Der
// Griff ⠿ sortiert nur im Bearbeiten-Modus um, weil ein Ziehen sehr wohl
// versehentlich passieren kann. Fortschritt und Würfel-Favorit bleiben auch
// im Nur-Lesen-Modus editierbar, weil sie im Spiel oft angefasst werden. Suchen, Filtern, Sortieren und
// Gruppieren helfen, wenn die Liste groß wird.

export type GroupBy = 'element' | 'kategorie';
// Gruppierung inklusive „keine" — dann läuft die Liste flach durch.
type Grouping = GroupBy | 'none';
const GROUP_LABEL: Record<GroupBy, string> = { element: 'Element', kategorie: 'Kategorie' };
const GROUP_NONE: Record<GroupBy, string> = { element: 'Ohne Element', kategorie: 'Ohne Kategorie' };

type SortBy = '' | 'name' | 'stufe' | 'fortschritt';
const SORT_LABEL: Record<Exclude<SortBy, ''>, string> = { name: 'Name', stufe: 'Stufe', fortschritt: 'Fortschritt' };
const SORT_ORDER: SortBy[] = ['', 'name', 'stufe', 'fortschritt'];

export function AbilityTable({
  magisch,
  persistKey,
  groupOptions,
  listSortLabel = 'Nach Liste',
}: {
  magisch: boolean;
  persistKey: string;
  groupOptions: GroupBy[];
  listSortLabel?: string;
}) {
  const { data, update, stats } = useChar();
  const list = data.abilities.filter((a) => a.magisch === magisch);
  // Für die Grad-Anzeige (Ability.derivedFrom, siehe abilityGrade) — über den
  // ganzen Bestand, nicht nur diesen Reiter: derivedFrom kann auf jede uid zeigen.
  const byUid = new Map(data.abilities.map((a) => [a.uid, a]));
  // Voreinstellung: keine Gruppierung — die Liste läuft flach durch. Wer aktiv
  // eine Gruppierung wählt, behält sie (persistiert je Nutzer).
  const [stored, setGroupBy] = usePersistedState<Grouping>(`${persistKey}:group`, 'none');
  const by: Grouping = stored === 'none' || groupOptions.includes(stored as GroupBy) ? stored : 'none';

  const [q, setQ] = useState('');
  const [fEl, setFEl] = useState('');
  const [fKat, setFKat] = useState('');
  const [fPassiv, setFPassiv] = useState<'' | 'passiv' | 'aktiv'>('');
  const [sort, setSort] = useState<SortBy>('');

  const mode = useDisplayMode();
  // Umsortieren (Griff) nur im Bearbeiten-Modus; Dialog und „+" auch im
  // Nur-Lesen-Modus, aber nie in der Verwaltung (inspect) oder im Druck.
  const canEdit = mode === 'edit';
  const canOpen = mode === 'edit' || mode === 'readonly';
  // Dialog: uid gesetzt = diesen Eintrag bearbeiten, null = neu anlegen.
  const [dlg, setDlg] = useState<{ uid: string | null } | null>(null);
  const [dragUid, setDragUid] = useState<string | null>(null);
  const [overUid, setOverUid] = useState<string | null>(null);

  const patch = (uid: string, p: Partial<Ability>) =>
    update(
      'abilities',
      data.abilities.map((a) => {
        if (a.uid === uid) return { ...a, ...p };
        // Höchstens ein Markenzeichen je Charakter (der Server erzwingt es
        // ebenfalls) — schon lokal abräumen, damit die Anzeige stimmt.
        return p.signatur ? { ...a, signatur: false } : a;
      }),
    );
  const setFort = (uid: string, v: number) => patch(uid, { fortschritt: v });
  const setFavorit = (uid: string, v: boolean) => patch(uid, { favorit: v });
  const addNew = (a: Ability) =>
    update('abilities', [...data.abilities.map((x) => (a.signatur ? { ...x, signatur: false } : x)), a]);
  const remove = (uid: string) => update('abilities', data.abilities.filter((a) => a.uid !== uid));
  // Den gezogenen Eintrag vor das Ziel setzen (in der Gesamtliste beider Reiter).
  const reorder = (from: string, to: string) => {
    if (from === to) return;
    const arr = data.abilities.slice();
    const i = arr.findIndex((a) => a.uid === from);
    if (i < 0) return;
    const [moved] = arr.splice(i, 1);
    const j = arr.findIndex((a) => a.uid === to);
    if (j < 0) return;
    arr.splice(j, 0, moved);
    update('abilities', arr);
  };

  const elemente = [...new Set(list.map((a) => a.element).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const kategorien = [...new Set(list.flatMap((a) => a.kategorien).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));

  const needle = q.trim().toLowerCase();
  // Suchen hat Vorrang und ignoriert die Auswahlfilter — man sucht im ganzen
  // Bestand, nicht nur im gerade gefilterten Ausschnitt.
  const filtered = list.filter((a) => {
    if (needle) return a.name.toLowerCase().includes(needle) || a.effekt.toLowerCase().includes(needle) || a.notiz.toLowerCase().includes(needle);
    if (fEl && a.element !== fEl) return false;
    if (fKat && !a.kategorien.includes(fKat)) return false;
    if (fPassiv === 'passiv' && !a.passiv) return false;
    if (fPassiv === 'aktiv' && a.passiv) return false;
    return true;
  });
  const sortFn = (a: Ability, b: Ability): number => {
    switch (sort) {
      case 'name':
        return a.name.localeCompare(b.name, 'de');
      case 'stufe':
        return a.stufe - b.stufe;
      case 'fortschritt':
        return b.fortschritt - a.fortschritt;
      default:
        return 0;
    }
  };

  // Das Markenzeichen (meistgenutzt) steht immer ganz oben — solange er im
  // aktuellen Filter überhaupt sichtbar ist. Er wird aus den Gruppen herausgelöst
  // und als angeheftete Zeile über allem gezeigt (nicht scroll-klebend).
  const sig = filtered.find((a) => a.signatur);
  const rest = sig ? filtered.filter((a) => a.uid !== sig.uid) : filtered;
  const groups = by === 'none' ? null : groupAbilities(rest, by);
  const filtering = needle !== '' || fEl !== '' || fKat !== '' || fPassiv !== '';
  // Umsortieren nur, wenn die Anzeige die gespeicherte Reihenfolge zeigt.
  const canReorder = canEdit && !filtering && sort === '' && by === 'none';
  const cols = (magisch ? 7 : 6) + (canEdit ? 1 : 0);
  const editing = dlg?.uid ? data.abilities.find((a) => a.uid === dlg.uid) : undefined;
  // Element and Kategorie are free text; suggestions = what the server sent
  // (stored + in use at load time) plus whatever was typed since, over BOTH
  // tabs, so a value entered a moment ago is offered for the next entry.
  const suggest = (base: string[], used: string[]) =>
    [...new Set([...base, ...used].map((v) => v.trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'de'));
  const elementVorschlaege = suggest(data.abilityLists.element, data.abilities.map((a) => a.element));
  const kategorieVorschlaege = suggest(data.abilityLists.kategorie, data.abilities.flatMap((a) => a.kategorien));
  const label = magisch ? 'Zauber' : 'Fähigkeit';

  const rowProps = (a: Ability, pinned?: boolean) => ({
    a,
    magisch,
    attrs: data.attributes,
    stats,
    byUid,
    pinned,
    onFort: (v: number) => setFort(a.uid, v),
    onFavorit: (v: boolean) => setFavorit(a.uid, v),
    onOpen: canOpen ? () => setDlg({ uid: a.uid }) : undefined,
    edit: canEdit
      ? {
          canReorder,
          dragging: dragUid === a.uid,
          dropBefore: overUid === a.uid && !!dragUid && dragUid !== a.uid,
          onDragStart: () => setDragUid(a.uid),
          onDragEnd: () => {
            setDragUid(null);
            setOverUid(null);
          },
          onDragOver: () => {
            if (overUid !== a.uid) setOverUid(a.uid);
          },
          onDrop: () => {
            if (dragUid) reorder(dragUid, a.uid);
            setDragUid(null);
            setOverUid(null);
          },
        }
      : undefined,
  });

  return (
    <div className="panel">
      <div className="abil-controls">
      <div className="abil-toolbar">
        <Field label="Suchen" className="notch-search" active={needle !== ''}>
          <input type="text" placeholder="Name, Effekt…" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        {magisch && elemente.length > 0 && (
          <Field label="Element" active={fEl !== ''}>
            <select value={fEl} onChange={(e) => setFEl(e.target.value)} title="Nach Element filtern">
              <option value="">alle Elemente</option>
              {elemente.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kategorien.length > 0 && (
          <Field label="Kategorie" active={fKat !== ''}>
            <select value={fKat} onChange={(e) => setFKat(e.target.value)} title="Nach Kategorie filtern">
              <option value="">Alle Kategorien</option>
              {kategorien.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Aktiv/Passiv" active={fPassiv !== ''}>
          <select value={fPassiv} onChange={(e) => setFPassiv(e.target.value as '' | 'passiv' | 'aktiv')} title="Passiv/aktiv">
            <option value="">Alle</option>
            <option value="aktiv">Nur aktive</option>
            <option value="passiv">Nur passive</option>
          </select>
        </Field>
        <Field label="Sortieren" className="notch-sort" active={sort !== ''}>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortBy)} title="Sortieren nach">
            {SORT_ORDER.map((s) => (
              <option key={s} value={s}>
                {s === '' ? listSortLabel : `Nach ${SORT_LABEL[s]}`}
              </option>
            ))}
          </select>
        </Field>
        {filtering && (
          <button
            className="small"
            title="Filter zurücksetzen"
            onClick={() => {
              setQ('');
              setFEl('');
              setFKat('');
              setFPassiv('');
            }}
          >
            ✕
          </button>
        )}
        {canOpen && (
          <button className="small abil-add" onClick={() => setDlg({ uid: null })}>
            + {label}
          </button>
        )}
      </div>

      <div className="abil-grouprow">
        <span className="muted">Gruppierung nach: </span>
        {groupOptions.map((g) => (
          <button
            key={g}
            className={`small${by === g ? ' active' : ''}`}
            title={by === g ? 'Gruppierung aufheben' : `Nach ${GROUP_LABEL[g]} gruppieren`}
            // Nochmal auf die aktive Gruppierung klicken hebt sie auf (flache Liste).
            onClick={() => setGroupBy(by === g ? 'none' : g)}
          >
            {GROUP_LABEL[g]}
          </button>
        ))}
      </div>
      </div>

      {list.length === 0 ? (
        <p className="muted">Noch {magisch ? 'keine Zauber' : 'keine Fähigkeiten'} eingetragen.</p>
      ) : filtered.length === 0 ? (
        <p className="muted">Nichts gefunden.</p>
      ) : (
        <div className="table-wrap">
          <table className="sheet abil-tab">
            <colgroup>
              {canEdit && <col style={{ width: '1.75rem' }} />}
              <col />
              <col style={{ width: 52 }} />
              {magisch && <col style={{ width: 52 }} />}
              <col style={{ width: '7em' }} />
              <col style={{ width: '9em' }} />
              <col style={{ width: 74 }} />
              <col />
            </colgroup>
            <thead>
              <tr>
                {canEdit && <th aria-label="Umsortieren" />}
                <th>Name</th>
                <th className="num">Stufe</th>
                {magisch && <th className="num">Kx</th>}
                <th className="num">Kosten</th>
                <th>Probe</th>
                <th className="num">Fortschritt</th>
                <th>Effekt</th>
              </tr>
            </thead>
            <tbody>
              {sig && (
                <AbilityRow key={sig.uid} {...rowProps(sig, true)} />
              )}
              {by === 'none'
                ? [...rest].sort(sortFn).map((a) => (
                    <AbilityRow key={a.uid} {...rowProps(a)} />
                  ))
                : [...groups!.entries()].map(([key, rows]) => (
                    <Fragment key={key || '__none'}>
                      <tr className="subtle-head">
                        <td colSpan={cols}>
                          <span className="sticky-label">
                            {key || GROUP_NONE[by]} <span className="muted">· {rows.length}</span>
                          </span>
                        </td>
                      </tr>
                      {[...rows].sort(sortFn).map((a) => (
                        <AbilityRow key={a.uid} {...rowProps(a)} />
                      ))}
                    </Fragment>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {filtering && <p className="muted abil-count">{filtered.length} von {list.length} angezeigt.</p>}

      <AbilityEditDialog
        // Closes when someone else deletes the entry being edited.
        open={dlg !== null && (!dlg.uid || !!editing)}
        onClose={() => setDlg(null)}
        ability={editing}
        magisch={magisch}
        abilities={data.abilities}
        elements={elementVorschlaege}
        kategorien={kategorieVorschlaege}
        onSave={(p) => dlg?.uid && patch(dlg.uid, p)}
        onAdd={addNew}
        onDelete={() => dlg?.uid && remove(dlg.uid)}
      />
    </div>
  );
}

interface RowEdit {
  canReorder: boolean;
  dragging: boolean;
  dropBefore: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: () => void;
  onDrop: () => void;
}

// Klicks auf eigene Bedienelemente in der Zeile (Würfeln, Favorit, Fortschritt,
// Notiz aufklappen) öffnen den Dialog nicht.
const isControl = (t: EventTarget | null): boolean =>
  t instanceof Element && !!t.closest('button, input, select, textarea, a, label, [role="button"]');

function AbilityRow({
  a,
  magisch,
  attrs,
  stats,
  byUid,
  onFort,
  onFavorit,
  pinned,
  onOpen,
  edit,
}: {
  a: Ability;
  magisch: boolean;
  attrs: Attributes;
  stats: StatBoni;
  byUid: ReadonlyMap<string, Ability>;
  onFort: (v: number) => void;
  onFavorit: (v: boolean) => void;
  pinned?: boolean;
  /** Klick auf die Zeile öffnet den Dialog (fehlt in Verwaltung und Druck). */
  onOpen?: () => void;
  /** Gesetzt im Bearbeiten-Modus: Griff sortiert um. */
  edit?: RowEdit;
}) {
  const grade = abilityGrade(a, byUid);
  const pzBase = probeExprZahl(attrs, a.probe);
  const signaturBonus = a.signatur ? signaturErleichterung(a.probe) : 0;
  const pz = pzBase != null ? pzBase + elementProbeBonus(a.element, stats) + signaturBonus : pzBase;
  const needsWeapon = probeExprHasWeaponTerm(a.probe);
  // Anmerkung neben `kosten` statt Verrechnung — siehe elementKostenBoni
  // (shared/src/items.ts): kosten ist Freitext und kann mehrere Energien
  // mischen (z. B. Blutmagie LE+AsP), es gibt keine Formel zum Anfassen.
  const kostenBoni = elementKostenBoni(a.element, stats);
  return (
    <tr
      className={
        [pinned && 'abil-pinned', onOpen && 'abil-editable', edit?.dragging && 'dragging', edit?.dropBefore && 'abil-drop-before']
          .filter(Boolean)
          .join(' ') || undefined
      }
      title={onOpen ? 'Klicken zum Bearbeiten' : undefined}
      onClick={onOpen ? (e) => !isControl(e.target) && onOpen() : undefined}
      onDragOver={
        edit?.canReorder
          ? (e) => {
              e.preventDefault();
              edit.onDragOver();
            }
          : undefined
      }
      onDrop={
        edit?.canReorder
          ? (e) => {
              e.preventDefault();
              edit.onDrop();
            }
          : undefined
      }
    >
      {edit && (
        <td className="grip-cell">
          <span
            className={`row-grip${edit.canReorder ? '' : ' disabled'}`}
            role="button"
            draggable={edit.canReorder}
            title={edit.canReorder ? 'Ziehen zum Umsortieren' : 'Zum Umsortieren Suche, Filter, Sortierung und Gruppierung zurücksetzen'}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', a.uid);
              edit.onDragStart();
            }}
            onDragEnd={edit.onDragEnd}
          >
            ⠿
          </span>
        </td>
      )}
      <td>
        {a.signatur && <span className="abil-sig-star" title="Markenzeichen">★</span>}
        <span className="abil-name">{a.name || '—'}</span>
        {a.passiv && <span className="abil-badge">passiv</span>}
        {grade > 1 && <span className="abil-badge">{abilityGradeLabel(grade)}</span>}
      </td>
      <td className="num">{a.stufe}</td>
      {magisch && <td className="num">{a.komplexitaet}</td>}
      <td className="num">
        {a.kosten}
        {RESOURCE_KEYS.map((k) => {
          const v = kostenBoni[k];
          if (!v) return null;
          return (
            <BonusWert key={k} quellen={stats.quellen[elementKostenBonusKey(a.element, k)]}>
              <span className="muted">
                {' '}
                {v > 0 ? '+' : ''}
                {v} {RES_ABBR[k]}
              </span>
            </BonusWert>
          );
        })}
      </td>
      <td className="abil-probe">
        {a.probe}
        {needsWeapon ? (
          <AbilityWeaponRollButton abilityId={a.id} title={a.name} />
        ) : (
          pz != null && (
            <>
              <BonusWert quellen={stats.quellen[elementProbeBonusKey(a.element)]}>
                <span className="muted" title={signaturBonus ? `Markenzeichen: Erleichterung +${signaturBonus} (2 je Würfel)` : undefined}>
                  {' '}
                  ({pz})
                </span>
              </BonusWert>
              <ProbeRollButton source={{ kind: 'ability', abilityId: a.id }} title={a.name} />
            </>
          )
        )}
        <AlwaysEditable>
          <FavPin active={a.favorit} onClick={() => onFavorit(!a.favorit)} />
        </AlwaysEditable>
      </td>
      <td className="num">
        <AlwaysEditable>
          <NumInput value={a.fortschritt} min={0} max={ABILITY_FORTSCHRITT_MAX} stepper onChange={onFort} />
        </AlwaysEditable>
      </td>
      <td className="abil-effekt">
        {a.effekt}
        <CollapsedText text={a.notiz} className="abil-note muted" />
      </td>
    </tr>
  );
}
