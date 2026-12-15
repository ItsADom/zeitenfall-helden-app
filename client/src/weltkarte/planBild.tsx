// The picture of a place plan (Ortsplan) for the world map. Rendered in the
// browser from the plan's player-visible data, with the VTT's own map layer
// (components/vttKartenEbene.tsx), so the picture looks like the table. Then
// uploaded and tiled like any picture map (docs/concepts/world-map.md,
// "Phase 2": "The plan's picture").
//
// An SVG drawn as an <img> may not load anything from outside, and it knows
// no CSS variables. So every href is inlined as a data URL before drawing,
// and the colours are fixed: the light theme's map colours, one picture for
// every viewer.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { PlanDaten } from 'shared';
import { CELL_PX, gridLinesPath, KartenBoden, KartenDefs, kartenEbenen, KartenHervorhebungen } from '../components/vttKartenEbene';

/** Light theme values of the map's CSS variables (styles/base/tokens.css). */
const FARBEN = { feld: '#fbf8ee', linie: '#e4ddce', text: '#292018', halo: '#ffffff' };

function PlanSvg({ plan, breite, hoehe, bildUrl }: { plan: PlanDaten; breite: number; hoehe: number; bildUrl: (slug: string) => string }) {
  const { cols, rows } = plan;
  const ebenen = kartenEbenen(plan.felder, plan.hervorhebungen);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={breite}
      height={hoehe}
      viewBox={`0 0 ${cols * CELL_PX} ${rows * CELL_PX}`}
      shapeRendering="geometricPrecision"
    >
      <defs>
        {/* Natural edges always on: the picture is the same for everyone, not a per-viewer setting. */}
        <KartenDefs ebenen={ebenen} cols={cols} rows={rows} seed={plan.seed} rauschkante hintergrund={FARBEN.feld} />
      </defs>
      <rect x={0} y={0} width={cols * CELL_PX} height={rows * CELL_PX} fill="url(#vtt-grid)" />
      <KartenBoden ebenen={ebenen} cols={cols} rows={rows} />
      <path d={gridLinesPath(cols, rows)} stroke={FARBEN.linie} strokeWidth={1} fill="none" />
      {[...plan.bilder]
        .sort((a, b) => a.z - b.z)
        .map((img, i) => (
          <g
            key={i}
            transform={`translate(${img.x * CELL_PX}, ${img.y * CELL_PX}) rotate(${img.rotation}, ${(img.w * CELL_PX) / 2}, ${(img.h * CELL_PX) / 2})`}
          >
            <image href={bildUrl(img.assetSlug)} width={img.w * CELL_PX} height={img.h * CELL_PX} opacity={img.opacity} preserveAspectRatio="none" />
          </g>
        ))}
      <KartenHervorhebungen ebenen={ebenen} />
      {plan.beschriftungen.map((l, i) => (
        <text
          key={i}
          x={l.x * CELL_PX}
          y={l.y * CELL_PX}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={16}
          fontWeight={700}
          fontFamily="system-ui, sans-serif"
          fill={FARBEN.text}
          stroke={FARBEN.halo}
          strokeWidth={4}
          paintOrder="stroke"
        >
          {l.text}
        </text>
      ))}
    </svg>
  );
}

async function alsDataUrl(url: string): Promise<string> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Bild nicht geladen (${res.status}).`);
  const blob = await res.blob();
  return await new Promise<string>((ok, fehler) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fehler(new Error('Bild nicht lesbar.'));
    r.readAsDataURL(blob);
  });
}

/** Replaces every non-data href with the resource itself, so the SVG stands alone. */
async function hrefsEinbetten(markup: string): Promise<string> {
  const urls = [...new Set([...markup.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:')))];
  const daten = await Promise.all(urls.map((u) => alsDataUrl(u.replace(/&amp;/g, '&'))));
  let out = markup;
  urls.forEach((u, i) => {
    out = out.split(`href="${u}"`).join(`href="${daten[i]}"`);
  });
  return out;
}

/**
 * The plan as a WebP picture of exactly `cols × pxProFeld` by
 * `rows × pxProFeld` pixels (the server checks the size: it sets the scale).
 */
export async function renderePlanbild(plan: PlanDaten, pxProFeld: number, bildUrl: (slug: string) => string): Promise<Blob> {
  const breite = plan.cols * pxProFeld;
  const hoehe = plan.rows * pxProFeld;

  const halter = document.createElement('div');
  const root = createRoot(halter);
  flushSync(() => root.render(<PlanSvg plan={plan} breite={breite} hoehe={hoehe} bildUrl={bildUrl} />));
  const markup = await hrefsEinbetten(halter.innerHTML);
  root.unmount();

  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = breite;
    canvas.height = hoehe;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Zeichenfläche nicht verfügbar.');
    ctx.drawImage(img, 0, 0, breite, hoehe);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/webp', 0.92));
    if (!blob) throw new Error('Das Bild konnte nicht erzeugt werden.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
