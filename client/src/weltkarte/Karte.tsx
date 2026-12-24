// The Leaflet map itself, wrapped imperatively: React owns the data, Leaflet
// owns the DOM inside the container.
//
// Coordinates: CRS.Simple with latLng(-y, x), so one map unit is one pixel
// of the original image and the tile grid starts at the image's top-left.
// Leaflet zoom 0 shows the original 1:1, which is pyramid level maxZoom; the
// tile layer's zoomOffset maps one to the other (server/src/weltkarte/kacheln.ts).
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import L from 'leaflet';
import type { FormArt, KartenOrt } from 'shared';
import type { KarteInfo } from './api';
import { kachelUrl } from './api';
import { escapeHtml, farbeVon, istGeheim, mitBeschriftung, typName } from './darstellung';
import { glyphHtml } from './glyphen';
import type { AnzeigeForm } from './ebenen';
import { FormEditor } from './formEditor';
import type { EditorDaten, FormAenderung } from './formEditor';

export interface Punkt {
  x: number;
  y: number;
}

/** A drawn line on top of the map (travel route leg, scale measurement). */
export interface Linie {
  punkte: Punkt[];
  /** CSS class for colour (.wk-etappe-N, .wk-messlinie). */
  klasse: string;
  gestrichelt?: boolean;
}

/** A shape being drawn (phase 4): its corners so far. */
export interface Entwurf {
  art: FormArt;
  punkte: Punkt[];
}

export interface KarteHandle {
  /** Centre a place in the strip the side panels leave free. */
  fliegeZu: (o: Punkt, linksFrei: number, rechtsFrei: number) => void;
  /** Leaflet zoom: 0 = 1:1, negative = zoomed out. */
  zoom: () => number;
  karte: () => L.Map | null;
}

const zuLL = (p: Punkt) => L.latLng(-p.y, p.x);
const ausLL = (ll: L.LatLng): Punkt => ({ x: Math.round(ll.lng), y: Math.round(-ll.lat) });

export const Karte = forwardRef<
  KarteHandle,
  {
    karte: KarteInfo;
    orte: KartenOrt[];
    gewaehlt: number | null;
    fadenkreuz: boolean;
    linien?: Linie[];
    onOrtKlick: (id: number) => void;
    /** `shift`: held during the click (drawing: no snapping). */
    onKartenKlick: (p: Punkt, mod: { shift: boolean }) => void;
    /** Right-click: map point plus viewport position. Unset = the browser's own menu. */
    onKartenMenue?: (p: Punkt, bei: { x: number; y: number }) => void;
    onZoom?: (zoom: number) => void;
    /** GM lens: places the group in view doesn't know (drawn faint). */
    unbekannt?: ReadonlySet<number>;
    /** GM lens: the name the group in view knows a place by, where it differs. */
    namen?: ReadonlyMap<number, string>;
    /** GM: places whose world differs from the canon (lens: in that group's timeline). */
    abweichend?: ReadonlySet<number>;
    /** Drawn layers (phase 4), already reduced to what is shown and how. */
    formen?: AnzeigeForm[];
    /** A shape being drawn; while set, place pins ignore clicks and double-click doesn't zoom. */
    entwurf?: Entwurf | null;
    /** Click on the first corner of an area being drawn (closes it). */
    onEntwurfSchliessen?: () => void;
    /** Double-click while drawing (finishes the shape). */
    onEntwurfFertig?: () => void;
    /** Edit mode: the edited layer's shapes and the selection; pins ignore clicks meanwhile. */
    bearbeitung?: EditorDaten | null;
    /** A finished corner drag or removal: the changed shapes, to save as one batch. */
    onFormAendern?: (a: FormAenderung[]) => void;
    onEditorFehler?: (text: string) => void;
  }
>(function Karte(
  {
    karte,
    orte,
    gewaehlt,
    fadenkreuz,
    linien,
    onOrtKlick,
    onKartenKlick,
    onKartenMenue,
    onZoom,
    unbekannt,
    namen,
    abweichend,
    formen,
    entwurf,
    onEntwurfSchliessen,
    onEntwurfFertig,
    bearbeitung,
    onFormAendern,
    onEditorFehler,
  },
  ref,
) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayer = useRef<L.LayerGroup | null>(null);
  const linienLayer = useRef<L.LayerGroup | null>(null);
  const formenLayer = useRef<L.LayerGroup | null>(null);
  const formLabelLayer = useRef<L.LayerGroup | null>(null);
  const formenRenderer = useRef<L.Renderer | null>(null);
  const entwurfLayer = useRef<L.LayerGroup | null>(null);
  // The rubber band from the last corner to the cursor; moved on every mouse
  // move without a React render.
  const gummiband = useRef<L.Polyline | null>(null);
  const entwurfRef = useRef<Entwurf | null>(null);
  entwurfRef.current = entwurf ?? null;
  // Labels of areas depend on the zoom (a label that doesn't fit is hidden).
  const [kartenZoom, setKartenZoom] = useState<number | null>(null);
  // Latest callbacks without re-creating the map on every render.
  const editor = useRef<FormEditor | null>(null);
  const cb = useRef({ onOrtKlick, onKartenKlick, onKartenMenue, onZoom, onEntwurfSchliessen, onEntwurfFertig, onFormAendern, onEditorFehler });
  cb.current = { onOrtKlick, onKartenKlick, onKartenMenue, onZoom, onEntwurfSchliessen, onEntwurfFertig, onFormAendern, onEditorFehler };

  // Map + tile layer: rebuilt when the map or its image version changes.
  useEffect(() => {
    if (!box.current) return;
    const { breite, hoehe, maxZoom } = karte;
    const grenzen = L.latLngBounds(zuLL({ x: 0, y: hoehe }), zuLL({ x: breite, y: 0 }));
    const map = L.map(box.current, {
      crs: L.CRS.Simple,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      maxZoom: 2,
      attributionControl: false,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Hineinzoomen', zoomOutTitle: 'Herauszoomen' }).addTo(map);
    if (karte.kachelVersion > 0) {
      L.tileLayer(kachelUrl(karte), {
        tileSize: karte.kachelGroesse,
        zoomOffset: maxZoom,
        minNativeZoom: -maxZoom,
        maxNativeZoom: 0,
        minZoom: -maxZoom - 2,
        maxZoom: 2,
        noWrap: true,
        bounds: grenzen,
        keepBuffer: 4,
      }).addTo(map);
    }
    map.fitBounds(grenzen);
    map.setMinZoom(Math.min(map.getZoom(), map.getBoundsZoom(grenzen)) - 0.5);
    map.setMaxBounds(grenzen.pad(0.15));
    // Drawn layers in panes of their own, below route lines (overlayPane,
    // 400) and markers (600): redrawing them can never put an area on top of
    // a route, and their labels stay under the place pins. Their own SVG
    // renderer is needed for a pane other than overlayPane.
    map.createPane('wkFormen').style.zIndex = '350';
    map.createPane('wkFormLabels').style.zIndex = '450';
    formenRenderer.current = L.svg({ pane: 'wkFormen' });
    formenLayer.current = L.layerGroup().addTo(map);
    formLabelLayer.current = L.layerGroup().addTo(map);
    // Lines below the markers, so a place stays clickable for snapping.
    linienLayer.current = L.layerGroup().addTo(map);
    markerLayer.current = L.layerGroup().addTo(map);
    // The shape being drawn sits above everything but the pins (which ignore
    // clicks while drawing anyway).
    entwurfLayer.current = L.layerGroup().addTo(map);
    gummiband.current = L.polyline([], { className: 'wk-entwurf-gummi', weight: 2, interactive: false }).addTo(map);
    editor.current = new FormEditor(
      map,
      (a) => cb.current.onFormAendern?.(a),
      (t) => cb.current.onEditorFehler?.(t),
    );
    map.on('click', (ev: L.LeafletMouseEvent) => cb.current.onKartenKlick(ausLL(ev.latlng), { shift: ev.originalEvent.shiftKey }));
    map.on('dblclick', () => {
      if (entwurfRef.current) cb.current.onEntwurfFertig?.();
    });
    map.on('mousemove', (ev: L.LeafletMouseEvent) => {
      const e = entwurfRef.current;
      const band = gummiband.current;
      if (!band) return;
      if (!e?.punkte.length) {
        band.setLatLngs([]);
        return;
      }
      const zuletzt = zuLL(e.punkte[e.punkte.length - 1]);
      // An area shows where it would close, too.
      band.setLatLngs(
        e.art === 'flaeche' && e.punkte.length > 1 ? [zuletzt, ev.latlng, zuLL(e.punkte[0])] : [zuletzt, ev.latlng],
      );
    });
    map.on('mouseout', () => gummiband.current?.setLatLngs([]));
    map.on('zoomend', () => {
      cb.current.onZoom?.(map.getZoom());
      setKartenZoom(map.getZoom());
    });
    mapRef.current = map;
    cb.current.onZoom?.(map.getZoom());
    setKartenZoom(map.getZoom());
    // The container's size settles after layout (sidebar, fonts).
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markerLayer.current = null;
      linienLayer.current = null;
      formenLayer.current = null;
      formLabelLayer.current = null;
      formenRenderer.current = null;
      entwurfLayer.current = null;
      gummiband.current = null;
      editor.current?.entfernen();
      editor.current = null;
    };
  }, [karte.id, karte.kachelVersion, karte.breite, karte.hoehe, karte.maxZoom, karte.kachelGroesse]);

  // Leaflet suppresses the browser's context menu as soon as anything listens,
  // so listen only while there is a menu of our own to show.
  const mitMenue = !!onKartenMenue;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mitMenue) return;
    const h = (ev: L.LeafletMouseEvent) =>
      cb.current.onKartenMenue?.(ausLL(ev.latlng), { x: ev.originalEvent.clientX, y: ev.originalEvent.clientY });
    map.on('contextmenu', h);
    return () => {
      map.off('contextmenu', h);
    };
  }, [mitMenue, karte.id, karte.kachelVersion, karte.breite, karte.hoehe, karte.maxZoom, karte.kachelGroesse]);

  // Markers: cheap enough to redraw whole for a few hundred places.
  useEffect(() => {
    const layer = markerLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const o of orte) {
      const roh = namen?.get(o.id) ?? o.name;
      const name = escapeHtml(roh);
      const label = mitBeschriftung(o) || o.id === gewaehlt ? `<span class="wk-pin-label">${name}</span>` : '';
      const html =
        `<div class="wk-pin${istGeheim(o) ? ' wk-pin--geheim' : ''}${o.id === gewaehlt ? ' wk-pin--gewaehlt' : ''}` +
        `${unbekannt?.has(o.id) ? ' wk-pin--unbekannt' : ''}${abweichend?.has(o.id) ? ' wk-pin--abweichend' : ''}"` +
        ` style="--c:${farbeVon(o)}"><i></i><b>${glyphHtml(o.typ)}</b>${label}</div>`;
      const m = L.marker(zuLL(o), {
        icon: L.divIcon({ html, className: 'wk-pin-host', iconSize: [26, 26], iconAnchor: [13, 30] }),
        title: `${roh} · ${typName(o.typ)}${abweichend?.has(o.id) ? ' (weicht vom Kanon ab)' : ''}`,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: o.id === gewaehlt ? 1000 : 0,
      });
      m.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        cb.current.onOrtKlick(o.id);
      });
      m.addTo(layer);
    }
  }, [orte, gewaehlt, karte.id, karte.kachelVersion, unbekannt, namen, abweichend]);

  // Drawn layers. Shapes are hoverable (tooltip) but never catch a click:
  // regions may cover the whole map, and a click on "free space" must still
  // reach the map (deselect a place, add a route point). Leaflet paths bubble
  // their clicks to the map by default; nothing here stops that, and nothing
  // is draggable outside edit mode (concept: "locked by default").
  useEffect(() => {
    const layer = formenLayer.current;
    const renderer = formenRenderer.current;
    if (!layer || !renderer) return;
    layer.clearLayers();
    for (const f of formen ?? []) {
      const lls = f.punkte.map(zuLL);
      const klassen = [
        'wk-form',
        `wk-form--${f.art}`,
        f.farbe ? '' : 'wk-form--ohne',
        f.blass ? 'wk-form--blass' : '',
        f.betont ? 'wk-form--betont' : '',
        f.abweichend ? 'wk-form--abweichend' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const optionen: L.PolylineOptions = { renderer, className: klassen, weight: f.art === 'linie' ? 3 : 2, bubblingMouseEvents: true };
      const pfad = f.art === 'flaeche' ? L.polygon(lls, optionen) : L.polyline(lls, optionen);
      pfad.bindTooltip(escapeHtml(f.titel), { sticky: true, direction: 'top', className: 'wk-form-tip', offset: [0, -8] });
      pfad.addTo(layer);
      if (f.farbe) pfad.getElement()?.setAttribute('style', `--c:${f.farbe}`);
      if (f.schraffur && f.art === 'flaeche') {
        L.polygon(lls, { renderer, className: `wk-form-schraffur${f.blass ? ' wk-form--blass' : ''}`, weight: 0, interactive: false }).addTo(layer);
      }
    }
  }, [formen, karte.id, karte.kachelVersion]);

  // Area labels: only where the area is big enough on screen for its name.
  useEffect(() => {
    const layer = formLabelLayer.current;
    if (!layer || kartenZoom === null) return;
    layer.clearLayers();
    const massstab = 2 ** kartenZoom; // CRS.Simple: zoom 0 = 1:1
    for (const f of formen ?? []) {
      if (!f.label || !f.labelBei) continue;
      const breitePx = f.breite * massstab;
      const hoehePx = f.hoehe * massstab;
      if (breitePx < Math.min(f.label.length * 7 + 16, 220) || hoehePx < 22) continue;
      L.marker(zuLL(f.labelBei), {
        pane: 'wkFormLabels',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          html: `<span class="wk-formlabel${f.blass ? ' wk-formlabel--blass' : ''}">${escapeHtml(f.label)}</span>`,
          className: 'wk-formlabel-host',
          iconSize: [0, 0],
        }),
      }).addTo(layer);
    }
  }, [formen, kartenZoom, karte.id, karte.kachelVersion]);

  // Route and measurement lines. Not interactive: clicks go through to the map.
  useEffect(() => {
    const layer = linienLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const l of linien ?? []) {
      const lls = l.punkte.map(zuLL);
      if (lls.length > 1) {
        L.polyline(lls, {
          className: `wk-linie ${l.klasse}`,
          weight: 4,
          dashArray: l.gestrichelt ? '8 8' : undefined,
          interactive: false,
        }).addTo(layer);
      }
      for (const ll of lls) {
        L.marker(ll, {
          interactive: false,
          keyboard: false,
          icon: L.divIcon({ html: '<span></span>', className: `wk-wegpunkt ${l.klasse}`, iconSize: [12, 12], iconAnchor: [6, 6] }),
        }).addTo(layer);
      }
    }
  }, [linien, karte.id, karte.kachelVersion]);

  useEffect(() => {
    if (box.current) box.current.classList.toggle('wk-fadenkreuz', fadenkreuz);
  }, [fadenkreuz]);

  // The shape being drawn: its outline so far and its corners. The first
  // corner of an area is a bigger target (a fixed radius in screen pixels, so
  // closing works at every zoom); its click doesn't reach the map.
  const zeichnet = !!entwurf;
  const bearbeitet = !!bearbeitung;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !box.current) return;
    box.current.classList.toggle('wk-zeichnet', zeichnet || bearbeitet);
    if (zeichnet) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    // Shift + drag would zoom to a box; Shift means "no snapping" here.
    if (zeichnet || bearbeitet) map.boxZoom.disable();
    else map.boxZoom.enable();
    if (!zeichnet) gummiband.current?.setLatLngs([]);
  }, [zeichnet, bearbeitet, karte.id, karte.kachelVersion]);

  // Edit mode: the editor owns its handles; it only gets the data.
  useEffect(() => {
    editor.current?.setze(bearbeitung ?? null);
  }, [bearbeitung, karte.id, karte.kachelVersion]);
  useEffect(() => {
    const layer = entwurfLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (!entwurf?.punkte.length) {
      gummiband.current?.setLatLngs([]);
      return;
    }
    const lls = entwurf.punkte.map(zuLL);
    const fl = entwurf.art === 'flaeche';
    if (fl && lls.length > 2) {
      L.polygon(lls, { className: 'wk-entwurf wk-entwurf--flaeche', weight: 0, interactive: false }).addTo(layer);
    }
    if (lls.length > 1) L.polyline(lls, { className: 'wk-entwurf', weight: 2.5, interactive: false }).addTo(layer);
    lls.forEach((ll, i) => {
      const start = i === 0 && fl && lls.length >= 3;
      const ecke = L.circleMarker(ll, {
        radius: start ? 8 : 4,
        className: `wk-entwurf-ecke${start ? ' wk-entwurf-ecke--start' : ''}`,
        weight: 2,
        interactive: start,
        bubblingMouseEvents: false,
      });
      if (start) {
        ecke.bindTooltip('Fläche schließen', { direction: 'top', className: 'wk-form-tip', offset: [0, -8] });
        ecke.on('click', () => cb.current.onEntwurfSchliessen?.());
        // A double-click here must not also finish via the map.
        ecke.on('dblclick', (ev) => L.DomEvent.stopPropagation(ev));
      }
      ecke.addTo(layer);
    });
  }, [entwurf, karte.id, karte.kachelVersion]);

  useImperativeHandle(ref, () => ({
    fliegeZu(p, linksFrei, rechtsFrei) {
      const map = mapRef.current;
      if (!map) return;
      const z = Math.max(map.getZoom(), -1);
      const ziel = map.project(zuLL(p), z).add([(rechtsFrei - linksFrei) / 2, 0]);
      map.flyTo(map.unproject(ziel, z), z, { duration: 0.6 });
    },
    zoom: () => mapRef.current?.getZoom() ?? 0,
    karte: () => mapRef.current,
  }));

  return (
    <>
      <div ref={box} className="wk-leaflet" />
      {/* Hatch for outline-only and unassigned areas, referenced from CSS (fill: url(#wk-schraffur)). */}
      <svg className="wk-defs" aria-hidden="true" focusable="false">
        <defs>
          <pattern id="wk-schraffur" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="9" className="wk-schraffur-linie" />
          </pattern>
        </defs>
      </svg>
    </>
  );
});
