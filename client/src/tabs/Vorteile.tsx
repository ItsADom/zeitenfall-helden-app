import { useState } from 'react';
import type { Vorteil, VorteilArt } from '@shared/vorteile';
import { VORTEIL_ART_EINZELN, VORTEIL_ART_LABELS, VORTEIL_ARTEN } from '@shared/vorteile';
import { bonusLabel } from '../components/bonusLabel';
import { useDisplayMode } from '../components/displayMode';
import { CollapsedText } from '../components/notes';
import { VorteilEditDialog } from '../components/VorteilEditDialog';
import { useChar } from '../pages/Character';

// Tab „Vorteile & Nachteile" (built in, replaces the former dynamic tab): one
// table per type, in VORTEIL_ARTEN order. Same workflow as the Zauber/
// Fähigkeiten tabs: „+ …" and a click on a row open VorteilEditDialog, also in
// read-only mode (the dialog doubles as the detail view); only the Verwaltung
// view (inspect) and print don't open it. The grip ⠿ reorders within a table,
// in edit mode only. An entry's bonuses count on the whole sheet (bogenBoni).

export default function VorteileTab() {
  const { data, update, catalogs } = useChar();
  const mode = useDisplayMode();
  const canEdit = mode === 'edit';
  const canOpen = mode === 'edit' || mode === 'readonly';
  // uid set = edit that entry; null = create one of type `art`.
  const [dlg, setDlg] = useState<{ uid: string | null; art: VorteilArt } | null>(null);
  const [dragUid, setDragUid] = useState<string | null>(null);
  const [overUid, setOverUid] = useState<string | null>(null);

  const list = data.vorteile;
  const patch = (uid: string, p: Partial<Vorteil>) => update('vorteile', list.map((v) => (v.uid === uid ? { ...v, ...p } : v)));
  const add = (v: Vorteil) => update('vorteile', [...list, v]);
  const remove = (uid: string) => update('vorteile', list.filter((v) => v.uid !== uid));
  // Put the dragged entry before the target (in the whole list; both are of
  // the same type, so the tables' own order follows).
  const reorder = (from: string, to: string) => {
    if (from === to) return;
    const arr = list.slice();
    const i = arr.findIndex((v) => v.uid === from);
    if (i < 0) return;
    const [moved] = arr.splice(i, 1);
    const j = arr.findIndex((v) => v.uid === to);
    if (j < 0) return;
    arr.splice(j, 0, moved);
    update('vorteile', arr);
  };

  const editing = dlg?.uid ? list.find((v) => v.uid === dlg.uid) : undefined;
  const boniText = (v: Vorteil) => v.boni.filter((b) => b.wert !== 0).map((b) => bonusLabel(b, catalogs.talents, catalogs.specialEnergies));

  return (
    <>
      {VORTEIL_ARTEN.map((art) => {
        const rows = list.filter((v) => v.art === art);
        return (
          <div className="panel" key={art}>
            <h3 className="has-actions">
              <span className="panel-title">{VORTEIL_ART_LABELS[art]}</span>
              {rows.length > 0 && <span className="muted panel-info">· {rows.length}</span>}
              <span className="head-rule" aria-hidden />
              {canOpen && (
                <span className="panel-actions">
                  <button type="button" className="small" onClick={() => setDlg({ uid: null, art })}>
                    + {VORTEIL_ART_EINZELN[art]}
                  </button>
                </span>
              )}
            </h3>
            {rows.length === 0 ? (
              <p className="muted">Keine Einträge.</p>
            ) : (
              <div className="table-wrap">
                <table className="sheet abil-tab vorteil-tab">
                  <colgroup>
                    {canEdit && <col style={{ width: '1.75rem' }} />}
                    <col style={{ width: '22%' }} />
                    <col style={{ width: '5rem' }} />
                    <col />
                    <col style={{ width: '24%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      {canEdit && <th aria-label="Umsortieren" />}
                      <th>Name</th>
                      <th>Wert</th>
                      <th>Beschreibung</th>
                      <th>Boni</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((v) => (
                      <tr
                        key={v.uid}
                        className={
                          [canOpen && 'abil-editable', dragUid === v.uid && 'dragging', overUid === v.uid && dragUid && dragUid !== v.uid && 'abil-drop-before']
                            .filter(Boolean)
                            .join(' ') || undefined
                        }
                        title={canOpen ? 'Klicken zum Bearbeiten' : undefined}
                        onClick={
                          canOpen
                            ? (e) => {
                                if (e.target instanceof Element && e.target.closest('button, a, [role="button"]')) return;
                                setDlg({ uid: v.uid, art });
                              }
                            : undefined
                        }
                        onDragOver={
                          canEdit && dragUid
                            ? (e) => {
                                // Only within the same table.
                                if (list.find((x) => x.uid === dragUid)?.art !== art) return;
                                e.preventDefault();
                                if (overUid !== v.uid) setOverUid(v.uid);
                              }
                            : undefined
                        }
                        onDrop={
                          canEdit
                            ? (e) => {
                                e.preventDefault();
                                if (dragUid) reorder(dragUid, v.uid);
                                setDragUid(null);
                                setOverUid(null);
                              }
                            : undefined
                        }
                      >
                        {canEdit && (
                          <td className="grip-cell">
                            <span
                              className="row-grip"
                              role="button"
                              draggable
                              title="Ziehen zum Umsortieren"
                              onDragStart={(e) => {
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', v.uid);
                                setDragUid(v.uid);
                              }}
                              onDragEnd={() => {
                                setDragUid(null);
                                setOverUid(null);
                              }}
                            >
                              ⠿
                            </span>
                          </td>
                        )}
                        <td>
                          <span className="abil-name">{v.name || '—'}</span>
                        </td>
                        <td>{v.wert}</td>
                        <td className="abil-effekt">
                          {v.beschreibung}
                          <CollapsedText text={v.notiz} className="abil-note muted" />
                        </td>
                        <td className="vorteil-boni">
                          {boniText(v).map((t, i) => (
                            <span key={i} className="abil-badge">
                              {t}
                            </span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}

      <VorteilEditDialog
        // Closes when someone else deletes the entry being edited.
        open={dlg !== null && (!dlg.uid || !!editing)}
        onClose={() => setDlg(null)}
        vorteil={editing}
        art={dlg?.art ?? 'vorteil'}
        talents={catalogs.talents}
        specialEnergies={catalogs.specialEnergies}
        elements={data.abilityLists.element}
        onSave={(p) => dlg?.uid && patch(dlg.uid, p)}
        onAdd={add}
        onDelete={() => dlg?.uid && remove(dlg.uid)}
      />
    </>
  );
}
