// Small 24×24 glyphs for place types and entry categories, filled with
// currentColor. Used twice: as React elements in the sidebar/panels, and as
// an HTML string inside Leaflet's divIcon markers (glyphHtml).
const PFADE: Record<string, string> = {
  // place types
  stadt: '<path d="M2 21V11l5-4 5 4v10zM12 21v-8l5-4 5 4v8z"/>',
  dorf: '<path d="M4 21V11l8-6 8 6v10h-6v-5h-4v5z"/>',
  hafen:
    '<circle cx="12" cy="4.5" r="2.5"/><path d="M11 7h2v12.9a6 6 0 0 0 5-5.4h-2l3-3.5 3 3.5h-2a8 8 0 0 1-16 0H2l3-3.5 3 3.5H6a6 6 0 0 0 5 5.4z"/>',
  burg: '<path d="M3 21V6h3v3h3V6h3v3h3V6h3v3h3V6v15h-7v-5h-4v5z"/>',
  tempel: '<path d="M12 2l10 6H2zM4 10h3v9H4zm6.5 0h3v9h-3zM17 10h3v9h-3zM2 20h20v2H2z"/>',
  ruine: '<path d="M3 21v-9l3-2v11zM9.5 21V5h4l-1.5 3 1.5 3v10zM17 21v-6l4-3v9zM2 20h20v2H2z"/>',
  gasthaus: '<path d="M4 5h11v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM15 8h2a3.5 3.5 0 0 1 0 7h-2v-2.2h2a1.3 1.3 0 0 0 0-2.6h-2z"/>',
  lager: '<path d="M12 3L1.5 21h8L12 16l2.5 5h8z"/>',
  versteck:
    '<path fill-rule="evenodd" d="M8 7a5 5 0 1 1 0 10A5 5 0 0 1 8 7zm0 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12.5 10.5H22v3h-2v3h-3v-3h-4.5z"/>',
  landschaft: '<path d="M1 20l8-13 4.5 7 3-4L23 20z"/>',
  sonstiges: '<path d="M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7L12 17.4l-6.2 3.7 1.6-7L2 9.3l7.1-.7z"/>',
  // entry categories
  allgemein:
    '<path fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1.3 8h2.6v8h-2.6zm0-4h2.6v2.6h-2.6z"/>',
  person: '<circle cx="12" cy="7" r="4.5"/><path d="M3 22a9 9 0 0 1 18 0z"/>',
  geschichte: '<path d="M5 3h11l3 3v15H5zm3 5v2h8V8zm0 4v2h8v-2zm0 4v2h5v-2z"/>',
  geruecht: '<path d="M3 4h18v12H9l-5 4v-4H3z"/>',
  handel:
    '<path fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12z"/><circle cx="12" cy="12" r="3"/>',
  gefahr: '<path fill-rule="evenodd" d="M12 2l11 20H1zm-1.3 7h2.6v6h-2.6zm0 8h2.6v2.6h-2.6z"/>',
  auftrag: '<path d="M5 2h2v20H5zM7 3h13l-3 5 3 5H7z"/>',
};

export function glyphHtml(key: string): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${PFADE[key] ?? PFADE.sonstiges}</svg>`;
}

/** The fixed paths above are our own constants, never user input. */
export function Glyphe({ k }: { k: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PFADE[k] ?? PFADE.sonstiges }} />;
}
