import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Is this key meant for an open dialog? For the pages' own window listeners: a
 * dialog can open over any page (InventarSuche). `defaultPrevented` covers the
 * case that the dialog's listener ran first and it is already gone.
 */
export const fuerDialog = (e: KeyboardEvent): boolean => e.defaultPrevented || document.querySelector('[aria-modal="true"]') !== null;

// Generischer modaler Dialog: Rahmen (Abdunkelung, Kopf mit Titel/Schließen,
// Fuß mit Aktionen) — der Inhalt kommt vom Aufrufer. Schließt per Escape,
// Klick auf die Abdunkelung, oder den Schließen-Knopf.
// These three are easily hit by accident, so with `geaendert` set they first ask
// whether to discard the input. The footer's „Abbrechen" is the caller's own
// button and closes directly.
// Rendered into document.body: a caller inside a sticky or transformed box
// (the sheet sidebar's „+ Begleiter") would otherwise trap the backdrop in
// that box's stacking context, under the top bar and tab bar. React context
// and events still flow through the portal as if it stayed in place.
export function Dialog({
  open,
  onClose,
  title,
  footer,
  children,
  wide,
  className,
  geaendert = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  footer: React.ReactNode;
  children: React.ReactNode;
  /** Wider panel (see `.dialog-panel--wide`) for content that doesn't fit the default 420px — a multi-column table, mainly. Omit for every normal dialog. */
  wide?: boolean;
  /** Extra class on the panel, for a dialog with a layout of its own. */
  className?: string;
  /** Unsaved input that closing would throw away (useGeaendert). Every dialog with fields sets it. */
  geaendert?: boolean;
}) {
  const [frage, setFrage] = useState(false);
  // Where the cursor was, so „Weiter bearbeiten" puts it back.
  const fokus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) setFrage(false);
  }, [open]);
  const weiter = useCallback(() => {
    setFrage(false);
    fokus.current?.focus();
  }, []);
  const schliessen = useCallback(() => {
    if (!geaendert) return onClose();
    fokus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFrage(true);
  }, [geaendert, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return;
      e.preventDefault(); // see fuerDialog
      if (frage) weiter();
      else schliessen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, frage, weiter, schliessen]);

  if (!open) return null;
  return createPortal(
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !frage) schliessen();
      }}
    >
      <div className={`dialog-panel${wide ? ' dialog-panel--wide' : ''}${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog-head">
          <h4>{title}</h4>
          <button type="button" className="dialog-close" onClick={schliessen} aria-label="Schließen">
            ✕
          </button>
        </div>
        <div className="dialog-body" onPointerDown={() => setFrage(false)}>
          {children}
        </div>
        {/* Keys: without them React reuses the footer's buttons for the question
            and the cursor stays in the field, where Enter would still submit. */}
        {frage ? (
          <div key="frage" className="dialog-foot" role="alert">
            <span className="dlg-foot-left dlg-frage">Änderungen verwerfen?</span>
            <button type="button" className="small" autoFocus onClick={weiter}>
              Weiter bearbeiten
            </button>
            <button type="button" className="danger" onClick={onClose}>
              Verwerfen
            </button>
          </div>
        ) : (
          <div key="fuss" className="dialog-foot">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
