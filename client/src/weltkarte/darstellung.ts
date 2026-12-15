// How a place looks and how it is filtered — the visual side of the
// visibility rules. Purely presentational: the server already sent only what
// this viewer may see, so nothing here guards a secret.
import { EINTRAG_KATEGORIEN, ORT_TYPEN } from 'shared';
import type { KartenOrt } from 'shared';
import type { KartenGruppe } from './api';

/** Six group colours (styles/pages/weltkarte.css), picked by group id so a group keeps its colour everywhere. */
export const gruppenFarbe = (gruppeId: number) => `var(--wk-gruppe-${gruppeId % 6})`;

/** GM-only classes: a place no group or only some groups know of. */
export const istGeheim = (o: Pick<KartenOrt, 'herkunft'>) => o.herkunft === 'geheim' || o.herkunft === 'aufgedeckt';

export function farbeVon(o: Pick<KartenOrt, 'herkunft' | 'gruppeId'>): string {
  if (o.herkunft === 'gruppe' && o.gruppeId !== null) return gruppenFarbe(o.gruppeId);
  // A player only ever gets 'bekannt' here: a place revealed to them looks
  // exactly like common knowledge, the GM's secret colour never reaches them.
  if (istGeheim(o)) return 'var(--wk-geheim)';
  return 'var(--accent)';
}

/**
 * Common places are drawn on the base image with their name already; every
 * other marker gets a label. A player can't tell revealed from common (by
 * design), so for them only their group's own places are labelled; the rest
 * name themselves on hover and when selected.
 */
export const mitBeschriftung = (o: KartenOrt) => o.herkunft === 'gruppe' || istGeheim(o);

/** Key of the "Herkunft" filter class a place falls into. */
export const herkunftKey = (o: KartenOrt) => (o.herkunft === 'gruppe' ? `g${o.gruppeId}` : o.herkunft);

export interface HerkunftKlasse {
  key: string;
  name: string;
  farbe: string;
}

export function herkunftKlassen(gmGesamt: boolean, gruppen: KartenGruppe[], ansicht: number | null): HerkunftKlasse[] {
  if (gmGesamt) {
    return [
      { key: 'alle', name: 'Allgemein bekannt', farbe: 'var(--accent)' },
      { key: 'aufgedeckt', name: 'Teilweise aufgedeckt', farbe: 'var(--wk-geheim)' },
      { key: 'geheim', name: 'Geheim', farbe: 'var(--wk-geheim)' },
      ...gruppen.map((g) => ({ key: `g${g.id}`, name: g.name, farbe: gruppenFarbe(g.id) })),
    ];
  }
  const eigene = gruppen.find((g) => g.id === ansicht);
  return [
    { key: 'bekannt', name: 'Bekannte Orte', farbe: 'var(--accent)' },
    ...(eigene ? [{ key: `g${eigene.id}`, name: `Orte von ${eigene.name}`, farbe: gruppenFarbe(eigene.id) }] : []),
  ];
}

export const typName = (k: string) => ORT_TYPEN.find((t) => t.key === k)?.name ?? k;
export const kategorieName = (k: string) => EINTRAG_KATEGORIEN.find((t) => t.key === k)?.name ?? k;

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
