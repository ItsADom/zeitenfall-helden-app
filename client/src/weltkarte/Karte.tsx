// The Leaflet map itself, wrapped imperatively: React owns the data, Leaflet
// owns the DOM inside the container.
//
// Coordinates: CRS.Simple with latLng(-y, x), so one map unit is one pixel
// of the original image and the tile grid starts at the image's top-left.
// Leaflet zoom 0 shows the original 1:1, which is pyramid level maxZoom; the
// tile layer's zoomOffset maps one to the other (server/src/weltkarte/kacheln.ts).
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import L from 'leaflet';
import type { KartenOrt } from 'shared';
import type { KarteInfo } from './api';
import { kachelUrl } from './api';
import { escapeHtml, farbeVon, istGeheim, mitBeschriftung, typName } from './darstellung';
import { glyphHtml } from './glyphen';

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
    onKartenKlick: (p: Punkt) => void;
    onZoom?: (zoom: number) => void;
    /** GM lens: places the group in view doesn't know (drawn faint). */
    unbekannt?: ReadonlySet<number>;
    /** GM lens: the name the group in view knows a place by, where it differs. */
    namen?: ReadonlyMap<number, string>;
  }
>(function Karte({ karte, orte, gewaehlt, fadenkreuz, linien, onOrtKlick, onKartenKlick, onZoom, unbekannt, namen }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayer = useRef<L.LayerGroup | null>(null);
  const linienLayer = useRef<L.LayerGroup | null>(null);
  // Latest callbacks without re-creating the map on every render.
  const cb = useRef({ onOrtKlick, onKartenKlick, onZoom });
  cb.current = { onOrtKlick, onKartenKlick, onZoom };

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
    // Lines below the markers, so a place stays clickable for snapping.
    linienLayer.current = L.layerGroup().addTo(map);
    markerLayer.current = L.layerGroup().addTo(map);
    map.on('click', (ev: L.LeafletMouseEvent) => cb.current.onKartenKlick(ausLL(ev.latlng)));
    map.on('zoomend', () => cb.current.onZoom?.(map.getZoom()));
    mapRef.current = map;
    cb.current.onZoom?.(map.getZoom());
    // The container's size settles after layout (sidebar, fonts).
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markerLayer.current = null;
      linienLayer.current = null;
    };
  }, [karte.id, karte.kachelVersion, karte.breite, karte.hoehe, karte.maxZoom, karte.kachelGroesse]);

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
        `${unbekannt?.has(o.id) ? ' wk-pin--unbekannt' : ''}"` +
        ` style="--c:${farbeVon(o)}"><i></i><b>${glyphHtml(o.typ)}</b>${label}</div>`;
      const m = L.marker(zuLL(o), {
        icon: L.divIcon({ html, className: 'wk-pin-host', iconSize: [26, 26], iconAnchor: [13, 30] }),
        title: `${roh} · ${typName(o.typ)}`,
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
  }, [orte, gewaehlt, karte.id, karte.kachelVersion, unbekannt, namen]);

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

  return <div ref={box} className="wk-leaflet" />;
});
