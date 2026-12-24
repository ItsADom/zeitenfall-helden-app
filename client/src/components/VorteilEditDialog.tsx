import { useLayoutEffect, useRef, useState } from 'react';
import { patchAbgleichen } from '@shared/abgleich';
import type { ItemBonus } from '@shared/items';
import type { Vorteil, VorteilArt } from '@shared/vorteile';
import { makeVorteil, VORTEIL_ART_EINZELN, VORTEIL_ARTEN } from '@shared/vorteile';
import type { SpecialEnergyCatalogRow, TalentCatalogRow } from './charSheet';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { useGeaendert } from './useGeaendert';
import { AlwaysEditable } from './displayMode';
import { BonusRowsEditor } from './itemDialogs';

// Create/edit dialog for an entry of the Vorteile & Nachteile tab, same shape
// as AbilityEditDialog: ONE dialog for creating (no `vorteil`) and editing.
// The type can be switched (a Vorteil that turns out to be a Nachteil). The
// bonuses always apply, there is no "worn" condition and no hidden row.
export function VorteilEditDialog({
  open,
  onClose,
  vorteil,
  art,
  talents,
  specialEnergies,
  elements,
  onSave,
  onAdd,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  /** Existing entry = edit; missing = create. */
  vorteil?: Vorteil;
  /** Type of a new entry (the table whose „+" was clicked). */
  art: VorteilArt;
  talents: TalentCatalogRow[];
  specialEnergies: SpecialEnergyCatalogRow[];
  elements: string[];
  onSave?: (patch: Partial<Vorteil>) => void;
  onAdd?: (v: Vorteil) => void;
  onDelete?: () => void;
}) {
  const [artVal, setArtVal] = useState<VorteilArt>(art);
  const [name, setName] = useState('');
  const [wert, setWert] = useState('');
  const [beschreibung, setBeschreibung] = useState('');
  const [notiz, setNotiz] = useState('');
  const [boni, setBoni] = useState<ItemBonus[]>([]);

  // As it was when the dialog opened: only what the dialog changed is saved.
  const anfang = useRef<Vorteil | undefined>(undefined);
  // Layout effect so the freshly opened dialog never paints the previous
  // entry's values (see AbilityEditDialog).
  useLayoutEffect(() => {
    if (!open) return;
    anfang.current = vorteil;
    setArtVal(vorteil?.art ?? art);
    setName(vorteil?.name ?? '');
    setWert(vorteil?.wert ?? '');
    setBeschreibung(vorteil?.beschreibung ?? '');
    setNotiz(vorteil?.notiz ?? '');
    setBoni(vorteil?.boni ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vorteil?.uid, art]);
  const geaendert = useGeaendert(open, [artVal, name, wert, beschreibung, notiz, boni], [vorteil?.uid, art]);

  const close = () => onClose();
  const einzeln = VORTEIL_ART_EINZELN[artVal];

  const commit = () => {
    if (!name.trim()) return;
    const patch: Partial<Vorteil> = { art: artVal, name: name.trim(), wert: wert.trim(), beschreibung, notiz, boni };
    if (vorteil) onSave?.(patchAbgleichen(anfang.current ?? vorteil, patch, vorteil));
    else onAdd?.(makeVorteil(patch));
    close();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      geaendert={geaendert}
      title={vorteil ? `${einzeln} bearbeiten` : `${einzeln} anlegen`}
      footer={
        <>
          {vorteil && onDelete && (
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
            {vorteil ? 'Speichern' : 'Anlegen'}
          </button>
        </>
      }
    >
      <div className="dlg-row2">
        <label className="dlg-field">
          Name
          <input value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && commit()} />
        </label>
        <label className="dlg-field">
          Art
          <select value={artVal} onChange={(e) => setArtVal(e.target.value as VorteilArt)}>
            {VORTEIL_ARTEN.map((a) => (
              <option key={a} value={a}>
                {VORTEIL_ART_EINZELN[a]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="dlg-field">
        Wert
        <input value={wert} placeholder="z. B. 3 oder III" onChange={(e) => setWert(e.target.value)} />
      </label>
      <label className="dlg-field">
        Beschreibung
        <textarea value={beschreibung} rows={3} onChange={(e) => setBeschreibung(e.target.value)} />
      </label>
      <label className="dlg-field">
        Notiz
        <textarea value={notiz} rows={2} onChange={(e) => setNotiz(e.target.value)} />
      </label>
      <AlwaysEditable>
        <BonusRowsEditor
          bonusse={boni}
          onChange={setBoni}
          talents={talents}
          specialEnergies={specialEnergies}
          elements={elements}
          isGm={false}
          allowHidden={false}
          label="Boni"
          labelTitle="Wirken dauerhaft, solange der Eintrag besteht. Negative Werte für Nachteile."
        />
      </AlwaysEditable>
    </Dialog>
  );
}
