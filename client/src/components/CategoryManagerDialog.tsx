import { useEffect, useMemo, useState } from 'react';
import { apiPut } from '../api';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';

interface CatRow {
  orig: string | null;
  name: string;
}

// Kategorien-Verwaltung (rename/remove-with-cascade) als eigener Dialog,
// direkt vom jeweiligen Item-Bildschirm aus erreichbar (Inventar, Gruppen-
// Vorrat, SL-Vorrat) statt nur über die Einstellungen-Seite — ein Bauteil für
// alle drei Owner-Scopes, nur `endpoint` unterscheidet sich zwischen ihnen.
export function CategoryManagerDialog({
  open,
  onClose,
  categories,
  endpoint,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  categories: string[];
  /** z.B. `/api/characters/:id/item-categories/manage`, `/api/groups/:id/...`, `/api/gm/...` */
  endpoint: string;
  /** Refetch: the server applies renames and removals to the items as well. */
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<CatRow[]>([]);
  const [saving, setSaving] = useState(false);

  // What the dialog started from. Updates arriving while it is open don't touch
  // the draft; categories added by others meanwhile are kept when saving.
  const [anfang, setAnfang] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setAnfang(categories);
    setRows(categories.map((c) => ({ orig: c, name: c })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const cleanNames = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of rows) {
      const n = r.name.trim();
      if (n && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    return out;
  }, [rows]);

  const changed = anfang.join(' ') !== cleanNames.join(' ');

  const save = async () => {
    setSaving(true);
    try {
      const renames = rows
        .filter((r) => r.orig !== null && r.name.trim() !== '' && r.name.trim() !== r.orig)
        .map((r) => ({ from: r.orig as string, to: r.name.trim() }));
      const removes = anfang.filter((o) => !rows.some((r) => r.orig === o));
      const vonAnderen = categories.filter((c) => !anfang.includes(c) && !cleanNames.includes(c));
      await apiPut(endpoint, { order: [...cleanNames, ...vonAnderen], renames, removes });
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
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
      <div className="cat-editor">
        {rows.map((r, i) => (
          <div className="cat-row" key={i}>
            <input
              value={r.name}
              placeholder="Kategoriename"
              onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <ConfirmDeleteButton title="Kategorie entfernen" onConfirm={() => setRows((rs) => rs.filter((_, j) => j !== i))} />
          </div>
        ))}
        <button type="button" className="small" onClick={() => setRows((rs) => [...rs, { orig: null, name: '' }])}>
          + Kategorie
        </button>
      </div>
    </Dialog>
  );
}
