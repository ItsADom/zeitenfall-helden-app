import { useEffect, useState } from 'react';
import type { NamensZeile } from '@shared/namenslisten';
import { apiGet, apiPut } from '../api';

/**
 * The draft of a "… verwalten" dialog. Loaded when it opens, then left alone:
 * saving sends what it started from along with the draft, and the server
 * merges that with whatever others changed meanwhile.
 */
export function useNamensliste<T extends NamensZeile>(open: boolean, url: string, fertig: () => void) {
  const [basis, setBasis] = useState<T[] | null>(null);
  const [rows, setRows] = useState<T[]>([]);
  const [saving, setSaving] = useState(false);
  const [fehler, setFehler] = useState('');

  useEffect(() => {
    if (!open) return;
    let aktuell = true;
    setBasis(null);
    setRows([]);
    setFehler('');
    apiGet<{ zeilen: T[] }>(url)
      .then(({ zeilen }) => {
        if (!aktuell) return;
        setBasis(zeilen);
        setRows(zeilen);
      })
      .catch((e) => aktuell && setFehler(e instanceof Error ? e.message : 'Laden fehlgeschlagen'));
    return () => {
      aktuell = false;
    };
  }, [open, url]);

  const save = async () => {
    setSaving(true);
    setFehler('');
    try {
      await apiPut(url, { basis, neu: rows });
      fertig();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen');
    } finally {
      setSaving(false);
    }
  };

  return { rows, setRows, save, saving, fehler, geladen: basis !== null, changed: basis !== null && JSON.stringify(basis) !== JSON.stringify(rows) };
}
