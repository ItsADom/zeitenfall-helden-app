import { useLayoutEffect, useRef, useState } from 'react';
import { patchAbgleichen } from '@shared/abgleich';
import type { Ability } from '@shared/abilities';
import { ABILITY_GRADE_MAX, ABILITY_STUFE_MAX, abilityGrade, abilityGradeLabel, makeAbilityUid } from '@shared/abilities';
import type { KostenTeil } from '@shared/kosten';
import { leseKosten, MAX_KOSTEN, schreibeKosten } from '@shared/kosten';
import { RESOURCE_KEYS, RESOURCE_LABELS } from '@shared/types';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { useGeaendert } from './useGeaendert';
import { FavPin } from './FavPin';

const num = (v: string): number => {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};

// Create/edit dialog for spells and abilities, opened from the Zauber/
// Fähigkeiten tabs (AbilityTable.tsx), same shape as AddItemDialog: ONE
// dialog for creating (no `ability`) and editing (`ability` set), flat rather
// than a wizard. Lernfortschritt stays in the tab row, where it changes most
// often. Element and Kategorie are free text; `elements`/`kategorien` are only
// auto-complete suggestions.
export function AbilityEditDialog({
  open,
  onClose,
  ability,
  magisch,
  abilities,
  elements,
  kategorien,
  spezialenergien,
  onSave,
  onAdd,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  /** Vorhandene Fähigkeit = Bearbeiten; fehlt sie, wird angelegt. */
  ability?: Ability;
  /** Nur beim Anlegen relevant (Bearbeiten übernimmt ability.magisch). */
  magisch: boolean;
  /** Gesamtbestand (beide Reiter) — für den „Aufgewertet von"-Picker und die Grad-Anzeige. */
  abilities: Ability[];
  elements: string[];
  kategorien: string[];
  /** Names of the character's special energies, offered next to the fixed three. */
  spezialenergien: string[];
  onSave?: (patch: Partial<Ability>) => void;
  onAdd?: (a: Ability) => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState('');
  const [element, setElement] = useState('');
  const [kategorienVal, setKategorienVal] = useState<string[]>([]);
  const [kategorienText, setKategorienText] = useState('');
  const [stufe, setStufe] = useState(0);
  const [komplexitaet, setKomplexitaet] = useState(0);
  const [teile, setTeile] = useState<KostenTeil[]>([]);
  const [zusatz, setZusatz] = useState('');
  const [probe, setProbe] = useState('');
  const [effekt, setEffekt] = useState('');
  const [notiz, setNotiz] = useState('');
  const [passiv, setPassiv] = useState(false);
  const [signatur, setSignatur] = useState(false);
  const [favorit, setFavorit] = useState(false);
  const [derivedFrom, setDerivedFrom] = useState('');

  const isMagisch = ability?.magisch ?? magisch;

  // As it was when the dialog opened: only what the dialog changed is saved.
  const anfang = useRef<Ability | undefined>(undefined);
  // The costs as read on opening: untouched ones keep the player's own spelling.
  const kostenAnfang = useRef('');
  // Layout effect, not a plain effect: the fields must be (re)filled BEFORE the
  // freshly opened dialog is painted. With useEffect the first frame showed
  // the previously edited entry's values, and fast typing (autofocus) could
  // land in that stale frame — a new entry then started with an old name.
  useLayoutEffect(() => {
    if (!open) return;
    anfang.current = ability;
    const kosten = leseKosten(ability?.kosten ?? '', isMagisch, spezialenergien);
    kostenAnfang.current = JSON.stringify(kosten);
    setTeile(kosten.teile);
    setZusatz(kosten.zusatz);
    if (ability) {
      setName(ability.name);
      setElement(ability.element);
      setKategorienVal(ability.kategorien);
      setKategorienText(ability.kategorien.join(', '));
      setStufe(ability.stufe);
      setKomplexitaet(ability.komplexitaet);
      setProbe(ability.probe);
      setEffekt(ability.effekt);
      setNotiz(ability.notiz);
      setPassiv(ability.passiv);
      setSignatur(ability.signatur);
      setFavorit(ability.favorit);
      setDerivedFrom(ability.derivedFrom);
    } else {
      setName('');
      setElement('');
      setKategorienVal([]);
      setKategorienText('');
      setStufe(magisch ? 1 : 0);
      setKomplexitaet(magisch ? 1 : 0);
      setProbe('');
      setEffekt('');
      setNotiz('');
      setPassiv(false);
      setSignatur(false);
      setFavorit(false);
      setDerivedFrom('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ability?.uid, magisch]);
  const geaendert = useGeaendert(
    open,
    [name, element, kategorienText, stufe, komplexitaet, teile, zusatz, probe, effekt, notiz, passiv, signatur, favorit, derivedFrom],
    [ability?.uid, magisch],
  );

  const byUid = new Map(abilities.map((a) => [a.uid, a]));

  // Würde `candidateUid` als derivedFrom für die gerade bearbeitete Fähigkeit
  // einen Zyklus schließen? Läuft die Kette AB dem Kandidaten hoch und prüft,
  // ob sie auf die eigene uid trifft — nur beim Bearbeiten relevant, ein neuer
  // Eintrag hat noch keine uid, auf die irgendwas zurückverweisen könnte.
  const wouldCycle = (candidateUid: string): boolean => {
    if (!ability) return false;
    let cur: string | undefined = candidateUid;
    const seen = new Set<string>();
    while (cur) {
      if (cur === ability.uid) return true;
      if (seen.has(cur)) break;
      seen.add(cur);
      cur = byUid.get(cur)?.derivedFrom || undefined;
    }
    return false;
  };
  // Nur derselbe magisch-Wert (Zauber leitet sich nur von Zauber ab, Fähigkeit
  // nur von Fähigkeit), nicht sich selbst, kein Grad-3-Kandidat (eine weitere
  // Aufwertung säße über ABILITY_GRADE_MAX) und kein Zyklus.
  const derivedOptions = abilities.filter(
    (a) => a.magisch === isMagisch && a.uid !== ability?.uid && abilityGrade(a, byUid) < ABILITY_GRADE_MAX && !wouldCycle(a.uid),
  );
  const grade = ability ? abilityGrade(ability, byUid) : 1;

  const setTeil = (i: number, patch: Partial<KostenTeil>) => setTeile((alt) => alt.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  // The usual energy first, for a further row one that isn't in use yet.
  const naechsteEnergie = () => {
    const ueblich = isMagisch ? 'ase' : 'aus';
    return [ueblich, ...RESOURCE_KEYS].find((k) => teile.every((t) => t.energie !== k)) ?? ueblich;
  };

  const close = () => onClose();

  const commit = () => {
    if (!name.trim()) return;
    const patch: Partial<Ability> = {
      name: name.trim(),
      element: isMagisch ? element : '',
      kategorien: kategorienVal,
      stufe,
      komplexitaet: isMagisch ? komplexitaet : 0,
      kosten: ability && JSON.stringify({ teile, zusatz }) === kostenAnfang.current ? (anfang.current ?? ability).kosten : schreibeKosten({ teile, zusatz }),
      probe,
      effekt,
      notiz,
      passiv,
      signatur,
      favorit,
      derivedFrom,
    };
    if (ability) onSave?.(patchAbgleichen(anfang.current ?? ability, patch, ability));
    else
      onAdd?.({
        id: 0,
        uid: makeAbilityUid(),
        magisch: isMagisch,
        fortschritt: 0,
        ...patch,
      } as Ability);
    close();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      geaendert={geaendert}
      title={ability ? `${isMagisch ? 'Zauber' : 'Fähigkeit'} bearbeiten` : `${isMagisch ? 'Zauber' : 'Fähigkeit'} anlegen`}
      footer={
        <>
          {ability && onDelete && (
            <span className="dlg-foot-left">
              <ConfirmDeleteButton
                title="Entfernen"
                onConfirm={() => {
                  onDelete();
                  close();
                }}
              >
                🗑 Löschen
              </ConfirmDeleteButton>
            </span>
          )}
          <button type="button" className="small" onClick={close}>
            Abbrechen
          </button>
          <button type="button" className="primary" disabled={!name.trim()} onClick={commit}>
            {ability ? 'Speichern' : isMagisch ? 'Zauber anlegen' : 'Fähigkeit anlegen'}
          </button>
        </>
      }
    >
      <label className="dlg-field">
        Name
        <input value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      </label>

      <div className="dlg-row2">
        <label className="dlg-field">
          Stufe {ability && grade > 1 && <span className="muted">· {abilityGradeLabel(grade)}</span>}
          <input
            type="number"
            min={0}
            max={ABILITY_STUFE_MAX}
            value={stufe}
            onChange={(e) => setStufe(Math.min(ABILITY_STUFE_MAX, num(e.target.value)))}
          />
        </label>
        {isMagisch && (
          <label className="dlg-field">
            Komplexität
            <input type="number" min={0} value={komplexitaet} onChange={(e) => setKomplexitaet(num(e.target.value))} />
          </label>
        )}
      </div>

      {isMagisch && (
        <label className="dlg-field">
          Element
          <input list="abil-dlg-elemente" value={element} placeholder="— ohne —" onChange={(e) => setElement(e.target.value)} />
          <datalist id="abil-dlg-elemente">
            {elements.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
        </label>
      )}

      <label className="dlg-field">
        Kategorie(n)
        <input
          list="abil-dlg-kategorien"
          value={kategorienText}
          placeholder="mit Komma trennen"
          title="Mehrere Kategorien mit Komma trennen — ein Eintrag kann in mehreren zugleich stehen."
          onChange={(e) => setKategorienText(e.target.value)}
          onBlur={() => setKategorienVal([...new Set(kategorienText.split(',').map((s) => s.trim()).filter(Boolean))])}
        />
        <datalist id="abil-dlg-kategorien">
          {kategorien.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      </label>

      <label className="dlg-field">
        Aufgewertet von
        <select value={derivedFrom} onChange={(e) => setDerivedFrom(e.target.value)}>
          <option value="">— keine (Grad 1 „Basis")</option>
          {derivedOptions.map((a) => (
            <option key={a.uid} value={a.uid}>
              {a.name || '—'}
            </option>
          ))}
        </select>
      </label>

      <div className="dlg-field" role="group" aria-label="Kosten">
        Kosten
        {teile.map((t, i) => (
          <div className="dlg-kosten" key={i}>
            <input
              type="number"
              min={0}
              max={MAX_KOSTEN}
              value={t.betrag}
              aria-label="Kosten, Betrag"
              onChange={(e) => setTeil(i, { betrag: Math.min(MAX_KOSTEN, Math.floor(num(e.target.value))) })}
            />
            <select value={t.energie} aria-label="Kosten, Energie" onChange={(e) => setTeil(i, { energie: e.target.value })}>
              {RESOURCE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {RESOURCE_LABELS[k].label}
                </option>
              ))}
              {[...new Set([...spezialenergien, ...teile.map((x) => x.energie)])]
                .filter((n) => n.trim() && !(RESOURCE_KEYS as string[]).includes(n))
                .map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
            </select>
            <label className="dlg-kosten-x" title="Der Betrag ist das Minimum. Wie viel es wirklich war, lässt sich nach dem Wurf im Chat eintragen.">
              <input type="checkbox" checked={t.variabel} onChange={(e) => setTeil(i, { variabel: e.target.checked })} />
              bis X
            </label>
            <button type="button" className="small" aria-label="Kosten entfernen" title="Entfernen" onClick={() => setTeile(teile.filter((_, j) => j !== i))}>
              ✕
            </button>
          </div>
        ))}
        <div className="dlg-kosten">
          <button
            type="button"
            className="small"
            onClick={() => setTeile([...teile, { betrag: 1, energie: naechsteEnergie(), variabel: false }])}
          >
            + Kosten
          </button>
          <input value={zusatz} aria-label="Kosten, Zusatz" placeholder="Zusatz, z. B. pro Satz" onChange={(e) => setZusatz(e.target.value)} />
        </div>
        {teile.length === 0 && zusatz.trim() !== '' && (
          <span className="dlg-kosten-hinweis">Reiner Text: Davon wird nichts automatisch abgezogen.</span>
        )}
      </div>
      <label className="dlg-field">
        Probe
        <input value={probe} placeholder="FF+FF+KL" onChange={(e) => setProbe(e.target.value)} />
      </label>
      <label className="dlg-field">
        Effekt
        <textarea value={effekt} rows={2} onChange={(e) => setEffekt(e.target.value)} />
      </label>
      <label className="dlg-field">
        Notiz
        <textarea value={notiz} rows={2} onChange={(e) => setNotiz(e.target.value)} />
      </label>

      <label className="dlg-checkbox-row">
        <input type="checkbox" checked={passiv} onChange={(e) => setPassiv(e.target.checked)} />
        Passiv
      </label>
      <label className="dlg-checkbox-row">
        <input type="checkbox" checked={signatur} onChange={(e) => setSignatur(e.target.checked)} />
        Markenzeichen
      </label>
      <div className="dlg-checkbox-row">
        <FavPin active={favorit} onClick={() => setFavorit((v) => !v)} />
        Würfel-Favorit
      </div>
    </Dialog>
  );
}
