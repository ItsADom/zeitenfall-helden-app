// How drawn layers look (phase 4): turns the layers this viewer received into
// what the map draws and what the sidebar's legend counts. Presentational
// only: the server already sent just this viewer's timeline, so nothing here
// guards a secret. For the GM the shared lens rules pick the timeline shown
// (formenDerZeitlinie): the canon without a lens, a group's world with one.
import { formenDerZeitlinie, labelPunkt } from 'shared';
import type { FormArt, FormStufe, KartenEbene, Punkt } from 'shared';

/** Highlighted legend entry: a legend id, or 'ohne' (outline-only and unassigned shapes). */
export type LegendenSchluessel = number | 'ohne';
export interface Hervorhebung {
  ebeneId: number;
  schluessel: LegendenSchluessel;
}

export interface AnzeigeForm {
  id: number;
  ebeneId: number;
  art: FormArt;
  punkte: Punkt[];
  /** Label inside an area; null = none. */
  label: string | null;
  /** Where the label goes (inside even for concave areas). */
  labelBei: Punkt | null;
  /** Bounding box size in map pixels, to hide labels that don't fit at the current zoom. */
  breite: number;
  hoehe: number;
  /** Hover text. */
  titel: string;
  /** Legend colour (#rrggbb); null = neutral grey. */
  farbe: string | null;
  /** Hatched: outline only, or an area with no legend entry (a shroud). */
  schraffur: boolean;
  /** Drawn faint: the group in the GM's lens doesn't know it, or another legend entry is highlighted. */
  blass: boolean;
  /** Part of the highlighted legend entry. */
  betont: boolean;
  /** GM: differs from the canon in the timeline shown (lens), or in some timeline (canon view). */
  abweichend: boolean;
}

export interface LegendenZeile {
  schluessel: LegendenSchluessel;
  name: string;
  farbe: string | null;
  anzahl: number;
}

export interface EbenenUebersicht {
  ebene: KartenEbene;
  legende: LegendenZeile[];
  anzahl: number;
}

/** One shape in the timeline being shown, before styling. */
interface Eintrag {
  id: number;
  art: FormArt;
  punkte: Punkt[];
  name: string | null;
  legendeId: number | null;
  /** null = the group in the GM's lens doesn't know it. */
  stufe: FormStufe | null;
  /** GM only: canon view = the groups whose timelines differ; lens = [that group] if it differs. */
  abweichendFuer: number[];
}

function eintraegeVon(e: KartenEbene, gmGesamt: boolean, blick: number | null): Eintrag[] {
  if (gmGesamt) {
    return formenDerZeitlinie(e, blick).map((z) => ({
      id: z.form.id,
      art: z.form.art,
      punkte: z.punkte,
      name: z.name,
      legendeId: z.legendeId,
      stufe: z.stufe,
      abweichendFuer: z.abweichendFuer,
    }));
  }
  return e.formen.map((f) => ({
    id: f.id,
    art: f.art,
    punkte: f.punkte,
    name: f.name,
    legendeId: f.legendeId,
    stufe: f.stufe,
    abweichendFuer: [],
  }));
}

/** Legend key of a shape: its entry, or 'ohne' when a player only knows the outline or there is none. */
function schluesselVon(x: Eintrag, gmGesamt: boolean): LegendenSchluessel {
  if (!gmGesamt && x.stufe === 'umriss') return 'ohne';
  return x.legendeId ?? 'ohne';
}

const OHNE_NAME = 'Unbekannt / ohne Zuordnung';

/** The sidebar's view: per layer its legend entries with counts in the shown timeline. */
export function ebenenUebersicht(ebenen: KartenEbene[], gmGesamt: boolean, blick: number | null): EbenenUebersicht[] {
  return ebenen.map((e) => {
    const eintraege = eintraegeVon(e, gmGesamt, blick);
    const zaehler = new Map<LegendenSchluessel, number>();
    for (const x of eintraege) {
      const k = schluesselVon(x, gmGesamt);
      zaehler.set(k, (zaehler.get(k) ?? 0) + 1);
    }
    const legende: LegendenZeile[] = e.legende.map((l) => ({ schluessel: l.id, name: l.name, farbe: l.farbe, anzahl: zaehler.get(l.id) ?? 0 }));
    const ohne = zaehler.get('ohne') ?? 0;
    if (ohne) legende.push({ schluessel: 'ohne', name: OHNE_NAME, farbe: null, anzahl: ohne });
    return { ebene: e, legende, anzahl: eintraege.length };
  });
}

function rahmen(punkte: Punkt[]): { breite: number; hoehe: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of punkte) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return punkte.length ? { breite: maxX - minX, hoehe: maxY - minY } : { breite: 0, hoehe: 0 };
}

/**
 * Everything the map draws for the shown layers, bottom to top in layer
 * order (areas of a layer before its lines, so lines stay visible on top).
 */
export function anzeigeFormen(
  ebenen: KartenEbene[],
  gmGesamt: boolean,
  blick: number | null,
  aus: ReadonlySet<number>,
  hervor: Hervorhebung | null,
): AnzeigeForm[] {
  const ergebnis: AnzeigeForm[] = [];
  for (const e of ebenen) {
    if (aus.has(e.id)) continue;
    const legende = new Map(e.legende.map((l) => [l.id, l]));
    const eintraege = eintraegeVon(e, gmGesamt, blick).sort(
      (a, b) => (a.art === b.art ? 0 : a.art === 'flaeche' ? -1 : 1) || a.id - b.id,
    );
    for (const x of eintraege) {
      // A player who only knows the outline gets no name or legend entry
      // anyway; the GM's lens shows the real colour with the hatch on top.
      const nurUmriss = x.stufe === 'umriss';
      const l = x.legendeId !== null ? legende.get(x.legendeId) : undefined;
      const farbe = !gmGesamt && nurUmriss ? null : (l?.farbe ?? null);
      const schluessel = schluesselVon(x, gmGesamt);
      const imFokus = hervor !== null && hervor.ebeneId === e.id;
      const betont = imFokus && hervor.schluessel === schluessel;
      const { breite, hoehe } = rahmen(x.punkte);
      const label = x.art === 'flaeche' && !(nurUmriss && !gmGesamt) ? (x.name ?? l?.name ?? null) : null;
      const teile = [x.name, l?.name].filter((t): t is string => !!t);
      const abweichend = x.abweichendFuer.length > 0;
      // The marker's words: under the lens this world differs, in the canon some do.
      const abweichung = !abweichend
        ? ''
        : blick !== null
          ? ' (weicht vom Kanon ab)'
          : ` (weicht ab in ${x.abweichendFuer.length} ${x.abweichendFuer.length === 1 ? 'Zeitlinie' : 'Zeitlinien'})`;
      ergebnis.push({
        id: x.id,
        ebeneId: e.id,
        art: x.art,
        punkte: x.punkte,
        label,
        labelBei: label ? labelPunkt(x.punkte, Math.max(1, Math.min(breite, hoehe) / 50)) : null,
        breite,
        hoehe,
        titel: (teile.length ? teile.join(' · ') : x.art === 'flaeche' ? 'Unbekanntes Gebiet' : 'Unbekannt') + abweichung,
        farbe,
        schraffur: nurUmriss || (x.art === 'flaeche' && !l),
        blass: (gmGesamt && blick !== null && x.stufe === null) || (imFokus && !betont),
        betont,
        abweichend,
      });
    }
  }
  return ergebnis;
}
