import { makeUid } from '@shared/items';
import type { HausZeile, NamensZeile } from '@shared/namenslisten';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { useNamensliste } from './useNamensliste';

// Houses: Verwaltung von Häusern UND ihren Räumen —
// strukturell wie CategoryManagerDialog (Umbenennen-mit-Kaskade, Entfernen-
// mit-Kaskade), nur eine Ebene tiefer verschachtelt. haus/raum auf Item sind
// freie Strings (kein Fremdschlüssel), also
// zieht der Server Umbenennen/Entfernen auf den Gegenständen nach.

function SucheAusKnopf({ an, ganzesHaus = false, name, onChange }: { an: boolean; ganzesHaus?: boolean; name: string; onChange: (an: boolean) => void }) {
  const text = ganzesHaus ? 'Das ganze Haus wird nicht durchsucht' : an ? 'Wird von der Suche ausgelassen' : 'Wird durchsucht';
  return (
    <button
      type="button"
      className={`small suche-aus${an ? ' suche-aus--an' : ''}`}
      aria-pressed={an}
      aria-label={`${name || 'Ohne Namen'}: aus der Suche ausblenden`}
      title={text}
      disabled={ganzesHaus}
      onClick={() => onChange(!an)}
    >
      🔍
    </button>
  );
}

export function HouseManagerDialog({
  open,
  onClose,
  groupId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  groupId: number;
  /** Refetch: the server applies renames and removals to the items as well. */
  onSaved: () => void;
}) {
  const { rows, setRows, save, saving, fehler, geladen, changed } = useNamensliste<HausZeile>(open, `/api/groups/${groupId}/houses/manage`, () => {
    onSaved();
    onClose();
  });

  const patchHouse = (uid: string, patch: Partial<HausZeile>) => setRows((rs) => rs.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  const setRooms = (uid: string, fn: (raeume: NamensZeile[]) => NamensZeile[]) =>
    setRows((rs) => rs.map((r) => (r.uid === uid ? { ...r, raeume: fn(r.raeume) } : r)));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      geaendert={changed}
      title="Häuser & Räume verwalten"
      wide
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
      <p className="muted">Entfernen eines Hauses/Raums setzt die betroffenen Gegenstände auf „nicht zugeordnet".</p>
      <p className="muted">
        Die Lupe legt fest, ob die Suche (Strg+K) dort sucht. Das gilt für die ganze Gruppe und eignet sich etwa für ein Bankschließfach.
      </p>
      {fehler && <p className="error">{fehler}</p>}
      <div className="cat-editor">
        {rows.map((r) => (
          <div key={r.uid} style={{ marginBottom: 12, paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>
            <div className="cat-row">
              <input value={r.name} placeholder="Hausname" onChange={(e) => patchHouse(r.uid, { name: e.target.value })} />
              <SucheAusKnopf an={!!r.sucheAus} name={r.name} onChange={(sucheAus) => patchHouse(r.uid, { sucheAus })} />
              <ConfirmDeleteButton title="Haus entfernen" onConfirm={() => setRows((rs) => rs.filter((x) => x.uid !== r.uid))} />
            </div>
            <div style={{ marginLeft: 20 }}>
              {r.raeume.map((rr) => (
                <div className="cat-row" key={rr.uid}>
                  <input
                    value={rr.name}
                    placeholder="Raumname"
                    onChange={(e) => setRooms(r.uid, (rs) => rs.map((x) => (x.uid === rr.uid ? { ...x, name: e.target.value } : x)))}
                  />
                  <SucheAusKnopf
                    an={!!r.sucheAus || !!rr.sucheAus}
                    ganzesHaus={!!r.sucheAus}
                    name={rr.name}
                    onChange={(sucheAus) => setRooms(r.uid, (rs) => rs.map((x) => (x.uid === rr.uid ? { ...x, sucheAus } : x)))}
                  />
                  <ConfirmDeleteButton
                    title="Raum entfernen"
                    onConfirm={() => setRooms(r.uid, (rs) => rs.filter((x) => x.uid !== rr.uid))}
                  />
                </div>
              ))}
              <button type="button" className="small" onClick={() => setRooms(r.uid, (rs) => [...rs, { uid: makeUid(), name: '' }])}>
                + Raum
              </button>
            </div>
          </div>
        ))}
        <button type="button" className="small" disabled={!geladen} onClick={() => setRows((rs) => [...rs, { uid: makeUid(), name: '', raeume: [] }])}>
          + Haus
        </button>
      </div>
    </Dialog>
  );
}
