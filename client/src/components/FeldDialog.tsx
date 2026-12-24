import { useLayoutEffect, useRef, useState } from 'react';
import { patchAbgleichen } from '@shared/abgleich';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { AlwaysEditable } from './displayMode';
import { NumInput, TextInput } from './inputs';
import type { Row } from './inputs';
import { useGeaendert } from './useGeaendert';

export interface DialogFeld {
  key: string;
  label: string;
  zahl?: boolean;
  title?: string;
  min?: number;
  max?: number;
}

/**
 * Edit dialog for a few plain values that have no dialog of their own (unarmed
 * combat, fighting styles, natural armour, carry bonus). Hands back only what
 * was changed in it, so an update arriving meanwhile survives. The caller
 * mounts it while it is open.
 */
export function FeldDialog({
  titel,
  felder,
  wert,
  pflicht,
  knopf = 'Speichern',
  onClose,
  onSave,
  onDelete,
}: {
  titel: string;
  felder: readonly DialogFeld[];
  /** The current values; the draft starts from them. */
  wert: Row;
  /** Field that must not be empty. */
  pflicht?: string;
  knopf?: string;
  onClose: () => void;
  onSave: (patch: Row) => void;
  onDelete?: () => void;
}) {
  const [d, setD] = useState<Row>(wert);
  const anfang = useRef<Row>(wert);
  useLayoutEffect(() => {
    anfang.current = wert;
    setD(wert);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const geaendert = useGeaendert(true, d);
  const bereit = !pflicht || String(d[pflicht] ?? '').trim() !== '';
  const speichern = () => {
    if (!bereit) return;
    const patch: Row = {};
    for (const f of felder) if (d[f.key] !== anfang.current[f.key]) patch[f.key] = d[f.key];
    onSave(patchAbgleichen(anfang.current, patch, wert));
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={titel}
      geaendert={geaendert}
      footer={
        <>
          {onDelete && (
            <span className="dlg-foot-left">
              <ConfirmDeleteButton
                title="Entfernen"
                onConfirm={() => {
                  onDelete();
                  onClose();
                }}
              >
                🗑 Löschen
              </ConfirmDeleteButton>
            </span>
          )}
          <button type="button" className="small" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="primary" disabled={!bereit} onClick={speichern}>
            {knopf}
          </button>
        </>
      }
    >
      <AlwaysEditable>
        <div className="feld-dialog">
          {felder.map((f) => (
            <label key={f.key} className={`dlg-field${f.zahl ? '' : ' feld-dialog-breit'}`} title={f.title}>
              {f.label}
              {f.zahl ? (
                <NumInput
                  value={Number(d[f.key]) || 0}
                  min={f.min}
                  max={f.max}
                  onChange={(v) => setD((x) => ({ ...x, [f.key]: v }))}
                  onEnter={speichern}
                />
              ) : (
                <TextInput value={String(d[f.key] ?? '')} onChange={(v) => setD((x) => ({ ...x, [f.key]: v }))} />
              )}
            </label>
          ))}
        </div>
      </AlwaysEditable>
    </Dialog>
  );
}
