// The shape editor on the map (phase 4, step 5, GM, desktop): handles for the
// selected shape's corners and edge midpoints, dragging with linked corners
// and snapping, removing corners. Imperative on purpose: a drag updates
// Leaflet objects directly (like the drawing rubber band) and never goes
// through React; only the drop reports one change set, which the page saves
// as ONE batch request (one transaction, so neighbours never end up half
// moved). The geometry rules are shared and tested (weltkarteBearbeiten.ts).
//
// The original shapes stay where they are while dragging; the editor draws
// the affected outlines as a preview on top, and the next data (the server's
// answer) replaces everything.
import L from 'leaflet';
import {
  eckeEinfuegen,
  eckeEntfernen,
  eckenBei,
  flaecheKreuztSich,
  gleicherPunkt,
  kantenVerknuepfen,
  rasteEin,
  rundePunkt,
  verschiebeEcken,
} from 'shared';
import type { EckenRef, GeoForm, Punkt } from 'shared';

export interface EditorDaten {
  /** The edited layer's shapes in the timeline shown (the lens's geometry). */
  formen: GeoForm[];
  gewaehlt: number | null;
  breite: number;
  hoehe: number;
}

export interface FormAenderung {
  id: number;
  punkte: Punkt[];
}

/** Snap radius and the like are in screen pixels, so they feel the same at every zoom. */
const RADIUS_PX = 10;

const zuLL = (p: Punkt) => L.latLng(-p.y, p.x);

/** Modifier keys as they are right now (Leaflet's drag events don't carry them). */
const tasten = { shift: false, alt: false };
const TASTEN_EREIGNISSE = ['keyup', 'mousemove', 'mousedown', 'pointermove', 'pointerdown'] as const;
function merkeTasten(e: KeyboardEvent | MouseEvent) {
  tasten.shift = e.shiftKey;
  tasten.alt = e.altKey;
}

export class FormEditor {
  private map: L.Map;
  private ebene = L.layerGroup();
  private vorschau = L.layerGroup();
  private daten: EditorDaten | null = null;
  /** Data that arrived during a drag, applied at its end. */
  private wartend: EditorDaten | null | undefined;
  private zieht = false;
  private aktiv: number | null = null; // the selected shape's corner index Delete removes
  private aendern: (a: FormAenderung[]) => void;
  private fehler: (text: string) => void;

  constructor(map: L.Map, aendern: (a: FormAenderung[]) => void, fehler: (text: string) => void) {
    this.map = map;
    this.aendern = aendern;
    this.fehler = fehler;
    map.createPane('wkEditor').style.zIndex = '640';
    this.ebene.addTo(map);
    this.vorschau.addTo(map);
    window.addEventListener('keydown', this.taste, true);
    // Pointer events too: Leaflet may cancel pointerdown, which suppresses the mouse ones.
    for (const t of TASTEN_EREIGNISSE) window.addEventListener(t, merkeTasten, true);
  }

  entfernen(): void {
    window.removeEventListener('keydown', this.taste, true);
    for (const t of TASTEN_EREIGNISSE) window.removeEventListener(t, merkeTasten, true);
    this.ebene.remove();
    this.vorschau.remove();
  }

  setze(daten: EditorDaten | null): void {
    if (this.zieht) {
      this.wartend = daten;
      return;
    }
    if (daten?.gewaehlt !== this.daten?.gewaehlt) this.aktiv = null;
    this.daten = daten;
    this.zeichne();
  }

  private get radius(): number {
    return RADIUS_PX / 2 ** this.map.getZoom();
  }

  private gewaehlteForm(): GeoForm | null {
    const d = this.daten;
    return d?.formen.find((f) => f.id === d.gewaehlt) ?? null;
  }

  private zeichne(): void {
    this.ebene.clearLayers();
    this.vorschau.clearLayers();
    const f = this.gewaehlteForm();
    if (!f) return;
    const lls = f.punkte.map(zuLL);
    const umriss = f.art === 'flaeche' ? L.polygon(lls) : L.polyline(lls);
    umriss.setStyle({ className: 'wk-editor-auswahl', weight: 2, interactive: false, fill: false });
    umriss.addTo(this.ebene);
    // Midpoints first, so corners sit on top where they come close.
    const n = f.punkte.length;
    const kanten = f.art === 'flaeche' ? n : n - 1;
    for (let i = 0; i < kanten; i++) {
      const a = f.punkte[i];
      const b = f.punkte[(i + 1) % n];
      this.mittelGriff(f, i, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    f.punkte.forEach((p, i) => this.eckGriff(f, i, p));
  }

  private griff(p: Punkt, klasse: string, titel: string): L.Marker {
    return L.marker(zuLL(p), {
      pane: 'wkEditor',
      draggable: true,
      keyboard: false,
      title: titel,
      icon: L.divIcon({ html: '<span></span>', className: `wk-griffpunkt ${klasse}`, iconSize: [14, 14], iconAnchor: [7, 7] }),
    }).addTo(this.ebene);
  }

  private eckGriff(f: GeoForm, index: number, p: Punkt): void {
    const verknuepft = eckenBei(this.daten?.formen ?? [], p).length > 1;
    const m = this.griff(
      p,
      `wk-griffpunkt--ecke${verknuepft ? ' wk-griffpunkt--verknuepft' : ''}${this.aktiv === index ? ' wk-griffpunkt--aktiv' : ''}`,
      verknuepft ? 'Gemeinsamer Punkt (Alt + Ziehen löst ihn)' : 'Punkt',
    );
    m.on('click', () => {
      this.aktiv = index;
      this.zeichne();
    });
    m.on('contextmenu', (ev: L.LeafletMouseEvent) => {
      L.DomEvent.preventDefault(ev.originalEvent);
      this.entferneEcke(f, index);
    });
    let refs: EckenRef[] = [];
    m.on('dragstart', () => {
      this.zieht = true;
      this.aktiv = index;
      refs = tasten.alt ? [{ formId: f.id, index }] : eckenBei(this.daten?.formen ?? [], p);
    });
    m.on('drag', () => {
      const ziel = this.ziel(m, refs);
      this.zeigeVorschau(verschiebeEcken(this.daten?.formen ?? [], refs, ziel.punkt), ziel.eingerastet);
    });
    m.on('dragend', () => {
      const ziel = this.ziel(m, refs);
      this.zieht = false;
      if (gleicherPunkt(ziel.punkt, p)) return this.dragEnde(); // no move, no save
      this.speichere(verschiebeEcken(this.daten?.formen ?? [], refs, ziel.punkt), ziel.punkt);
    });
  }

  private mittelGriff(f: GeoForm, nach: number, p: Punkt): void {
    const m = this.griff(p, 'wk-griffpunkt--mitte', 'Ziehen fügt einen Punkt ein');
    m.on('dragstart', () => {
      this.zieht = true;
    });
    const neu = (ziel: Punkt) => new Map([[f.id, eckeEinfuegen(f.punkte, nach, ziel)]]);
    m.on('drag', () => {
      const ziel = this.ziel(m, []);
      this.zeigeVorschau(neu(ziel.punkt), ziel.eingerastet);
    });
    m.on('dragend', () => {
      const ziel = this.ziel(m, []);
      this.zieht = false;
      this.aktiv = nach + 1;
      this.speichere(neu(ziel.punkt), ziel.punkt);
    });
  }

  /** Where a dragged handle would land: snapped (unless Shift), inside the image, rounded. */
  private ziel(m: L.Marker, bewegt: EckenRef[]): { punkt: Punkt; eingerastet: Punkt | null } {
    const ll = m.getLatLng();
    const d = this.daten;
    const roh = { x: Math.min(Math.max(ll.lng, 0), d?.breite ?? ll.lng), y: Math.min(Math.max(-ll.lat, 0), d?.hoehe ?? -ll.lat) };
    if (!tasten.shift && d) {
      const r = rasteEin(roh, d.formen, this.radius, bewegt);
      if (r) return { punkt: r.punkt, eingerastet: r.punkt };
    }
    return { punkt: rundePunkt(roh), eingerastet: null };
  }

  private zeigeVorschau(neu: Map<number, Punkt[]> | string, eingerastet: Punkt | null): void {
    this.vorschau.clearLayers();
    if (typeof neu === 'string') return;
    for (const [id, punkte] of neu) {
      const art = this.daten?.formen.find((f) => f.id === id)?.art;
      const lls = punkte.map(zuLL);
      (art === 'flaeche' ? L.polygon(lls) : L.polyline(lls))
        .setStyle({ className: 'wk-editor-vorschau', weight: 2, interactive: false, fill: art === 'flaeche' })
        .addTo(this.vorschau);
    }
    if (eingerastet) {
      L.circleMarker(zuLL(eingerastet), { radius: 9, className: 'wk-editor-einrasten', weight: 2, interactive: false }).addTo(this.vorschau);
    }
  }

  private dragEnde(): void {
    const w = this.wartend;
    this.wartend = undefined;
    if (w !== undefined) this.setze(w);
    else this.zeichne();
  }

  /**
   * Validates and reports a change: plus the neighbours whose edge the
   * dropped corner now lies on (edge snap), refused when an area would
   * cross itself. On refusal the preview goes back to the data.
   */
  private speichere(neu: Map<number, Punkt[]> | string, punkt: Punkt): void {
    const formen = this.daten?.formen ?? [];
    if (typeof neu === 'string') {
      this.fehler(neu);
      return this.dragEnde();
    }
    const danach = formen.map((f) => ({ ...f, punkte: neu.get(f.id) ?? f.punkte }));
    for (const [id, punkte] of kantenVerknuepfen(danach, [punkt], new Set(neu.keys()))) neu.set(id, punkte);
    for (const [id, punkte] of neu) {
      if (formen.find((f) => f.id === id)?.art === 'flaeche' && flaecheKreuztSich(punkte)) {
        this.fehler('Die Fläche würde sich selbst kreuzen.');
        return this.dragEnde();
      }
    }
    this.aendern([...neu].map(([id, punkte]) => ({ id, punkte })));
    this.dragEnde();
    // Keep the result visible until the server's answer replaces the data.
    this.zeigeVorschau(neu, null);
  }

  private entferneEcke(f: GeoForm, index: number): void {
    const r = eckeEntfernen(f.art, f.punkte, index);
    if (typeof r === 'string') return this.fehler(r);
    if (f.art === 'flaeche' && flaecheKreuztSich(r)) return this.fehler('Die Fläche würde sich selbst kreuzen.');
    this.aktiv = null;
    this.aendern([{ id: f.id, punkte: r }]);
  }

  /** Delete / Backspace removes the active corner (not while typing or in a dialog). */
  private taste = (e: KeyboardEvent) => {
    merkeTasten(e);
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    const ziel = e.target as HTMLElement | null;
    if (ziel?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
    const f = this.gewaehlteForm();
    if (!f || this.aktiv === null || this.aktiv >= f.punkte.length) return;
    e.preventDefault();
    this.entferneEcke(f, this.aktiv);
  };
}
