// The mouse wheel must never change a value: browsers step a focused number
// field when the wheel turns over it, so scrolling on after a click silently
// changed talents, energies or item counts. Losing the focus stops that, and
// the page scrolls on as expected. Capture, so no component can miss it.
window.addEventListener(
  'wheel',
  (e) => {
    const feld = e.target;
    if (feld instanceof HTMLInputElement && feld.type === 'number' && feld === document.activeElement) feld.blur();
  },
  { capture: true, passive: true },
);
