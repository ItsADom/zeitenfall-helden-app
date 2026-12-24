import { makeUid } from '@shared/items';
import type { NamensZeile } from '@shared/namenslisten';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { useNamensliste } from './useNamensliste';

// Kategorien-Verwaltung (rename/remove-with-cascade) als eigener Dialog,
// direkt vom jeweiligen Item-Bildschirm aus erreichbar (Inventar, Gruppen-
// Vorrat, SL-Vorrat) statt nur über die Einstellungen-Seite — ein Bauteil für
// alle drei Owner-Scopes, nur `endpoint` unterscheidet sich zwischen ihnen.
export function CategoryManagerDialog({
  open,
  onClose,
  endpoint,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** z.B. `/api/characters/:id/item-categories/manage`, `/api/groups/:id/...`, `/api/gm/...` */
  endpoint: string;
  /** Refetch: the server applies renames and removals to the items as well. */
  onSaved: () => void;
}) {
  const { rows, setRows, save, saving, fehler, geladen, changed } = useNamensliste<NamensZeile>(open, endpoint, () => {
    onSaved();
    onClose();
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      geaendert={changed}
      title="Kategorien verwalten"
      footer={
        <>
          <button type="button" className="small" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="primary" disabled={!changed || saving} onClick={save}>
            Speichern
          </button>
        </>
      }
    >
      <p className="muted">Entfernen einer Kategorie setzt alle Gegenstände darin auf „ohne Kategorie".</p>
      {fehler && <p className="error">{fehler}</p>}
      <div className="cat-editor">
        {rows.map((r) => (
          <div className="cat-row" key={r.uid}>
            <input
              value={r.name}
              placeholder="Kategoriename"
              onChange={(e) => setRows((rs) => rs.map((x) => (x.uid === r.uid ? { ...x, name: e.target.value } : x)))}
            />
            <ConfirmDeleteButton title="Kategorie entfernen" onConfirm={() => setRows((rs) => rs.filter((x) => x.uid !== r.uid))} />
          </div>
        ))}
        <button type="button" className="small" disabled={!geladen} onClick={() => setRows((rs) => [...rs, { uid: makeUid(), name: '' }])}>
          + Kategorie
        </button>
      </div>
    </Dialog>
  );
}
