import type { ItemText } from '@shared/items';
import { makeUid } from '@shared/items';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { TextInput } from './inputs';
import { CollapsedText } from './notes';

// UX counterpart to MAX_TEXTE_PRO_ITEM in server/src/characterData.ts.
const MAX_TEXTE_PRO_ITEM = 20;

/**
 * GM editor for an item's revealable text sections (ItemText). Like the other
 * hidden values there is no hide button: new sections start hidden, revealing
 * is one-way.
 */
export function ItemTexteEditor({ texte, onChange }: { texte: ItemText[]; onChange: (next: ItemText[]) => void }) {
  const patch = (uid: string, p: Partial<ItemText>) => onChange(texte.map((t) => (t.uid === uid ? { ...t, ...p } : t)));
  return (
    <div className="dlg-fade-group">
      <div className="dlg-group-label" title="Einzeln aufdeckbare Texte. Nur die Spielleitung kann sie bearbeiten.">
        Geheime Texte
      </div>
      <div className="item-texte-editor">
        {texte.map((t) => (
          <div className="item-text-row" key={t.uid}>
            <TextInput value={t.text} onChange={(text) => patch(t.uid, { text })} />
            <div className="item-text-actions">
              {t.verborgen ? (
                <>
                  <ConfirmDeleteButton
                    title="Text aufdecken (einseitig, lässt sich nicht rückgängig machen)"
                    className="small"
                    onConfirm={() => patch(t.uid, { verborgen: false })}
                  >
                    👁 Aufdecken
                  </ConfirmDeleteButton>
                  <label className="dlg-checkbox-row" title="Spieler sehen „???“, solange der Text verdeckt ist. Ohne Haken ist er für sie gar nicht vorhanden.">
                    <input type="checkbox" checked={t.andeuten} onChange={(e) => patch(t.uid, { andeuten: e.target.checked })} />
                    Als „???“ andeuten
                  </label>
                </>
              ) : (
                <span className="muted">Aufgedeckt</span>
              )}
              <ConfirmDeleteButton title="Text entfernen" onConfirm={() => onChange(texte.filter((x) => x.uid !== t.uid))} />
            </div>
          </div>
        ))}
        <button
          type="button"
          className="small"
          disabled={texte.length >= MAX_TEXTE_PRO_ITEM}
          onClick={() => onChange([...texte, { uid: makeUid(), text: '', verborgen: true, andeuten: false }])}
        >
          + Geheimer Text
        </button>
      </div>
    </div>
  );
}

/**
 * Read-only display next to the note. Needs no role: a hidden section only has
 * content in the GM's copy, for players a teased one arrives empty.
 */
export function ItemTexteAnzeige({ texte }: { texte: ItemText[] }) {
  if (!texte.length) return null;
  return (
    <div className="item-texte">
      {texte.map((t) =>
        !t.verborgen ? (
          <CollapsedText key={t.uid} text={t.text} className="static-value static-text" />
        ) : t.text ? (
          <div key={t.uid} className="static-value static-text chip-verborgen" title="Für Spieler noch verborgen">
            🔒 <CollapsedText text={t.text} className="item-text-geheim" />
          </div>
        ) : (
          <div key={t.uid} className="static-value static-text chip-verborgen" title="Von der Spielleitung noch nicht aufgedeckt">
            ???
          </div>
        ),
      )}
    </div>
  );
}
