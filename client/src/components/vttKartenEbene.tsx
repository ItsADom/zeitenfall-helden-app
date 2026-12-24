// The VTT's static map layer: what a scene looks like without anything you
// can pick up (tokens, measurements, fog, selection). Lives apart from
// pages/VirtualTable.tsx so the world map can render a place plan's picture
// with the very same look (docs/concepts/world-map.md, "Phase 2", step 7).
//
// The pieces render exactly the elements VirtualTable rendered inline before,
// in the same order, so the table's SVG is byte-identical. Ids are global
// (tile-tex-*, tile-filter-*, tile-mask-*, tile-wolke, vtt-grid): one map
// layer per document.
//
// No CSS import here (CLAUDE.md: the cascade lives in styles/*).
import { parseTileValue } from '@shared/board';
import { TILE_MATERIALS, TILE_MATERIAL_BY_KEY } from '@shared/boardTiles';
import { generatedWaterTexture } from './vttWater';

/** Board pixels per field. One field is one Schritt (1 m). */
export const CELL_PX = 40;

// Wie viele Zellen EIN Texturbild abdeckt — an den Brettkoordinaten verankert,
// nicht an der Zelle, damit eine nahtlose Textur über Zellgrenzen hinweg
// durchgehend bleibt (siehe "Repetition — anchored to the board, not the
// cell" im Plan). Maßstäblich auch richtig: die Vorlagen sind Aufnahmen von
// 2–4 m Boden, ein Feld ist ein Schritt.
const TEX_SPAN_CELLS = 3;

export function textureHref(key: string): string {
  const mat = TILE_MATERIALS.find((m) => m.key === key);
  if (mat?.datei) return `/tiles/${mat.datei}`;
  return generatedWaterTexture(key === 'wasser-tief' ? 'wasser-tief' : 'wasser-seicht');
}

// Eine Zeile je Gitterlinie, zu EINEM <path> zusammengefasst — billiger als
// ein Knoten je Zelle, siehe der Prototyp (Texturen.html).
export function gridLinesPath(cols: number, rows: number): string {
  let d = '';
  for (let x = 0; x <= cols; x++) d += `M${x * CELL_PX} 0V${rows * CELL_PX}`;
  for (let y = 0; y <= rows; y++) d += `M0 ${y * CELL_PX}H${cols * CELL_PX}`;
  return d;
}

/** Painted tiles and highlights, grouped the way the SVG draws them. */
export interface KartenEbenen {
  colorFillGroups: Map<string, string[]>;
  materialCells: Map<string, Set<string>>;
  usedMaterialKeys: string[];
  highlightGroups: Map<string, string[]>;
}

export function kartenEbenen(tiles: Record<string, string>, highlights: Record<string, string>): KartenEbenen {
  // Farbe direkt als Pfad (unverändert) — Textur bekommt seit Phase 7 eine
  // eigene, nach Material gruppierte Maske statt eines einfachen Pfads, siehe
  // materialCells/usedMaterialKeys unten und "Autotiling ohne Kantenkunst" im
  // Plan. EIN <path> pro Farbe hält die Knotenzahl bei großflächig bemalten
  // Bereichen klein.
  const colorFillGroups = new Map<string, string[]>();
  // Zellschlüssel ("x,y", roh) je Material — die Masken-/Filter-Ebene rechnet
  // komplett in Zell-Einheiten (siehe die skalierte <g> unten), nicht in
  // Brett-Pixeln wie der Rest der Karte.
  const materialCells = new Map<string, Set<string>>();
  for (const [key, value] of Object.entries(tiles)) {
    const parsed = parseTileValue(value);
    if (!parsed) continue;
    if (parsed.kind === 'color') {
      const [xs, ys] = key.split(',');
      const x = Number(xs) * CELL_PX;
      const y = Number(ys) * CELL_PX;
      const seg = `M${x} ${y}h${CELL_PX}v${CELL_PX}h${-CELL_PX}Z`;
      const list = colorFillGroups.get(parsed.hex);
      if (list) list.push(seg);
      else colorFillGroups.set(parsed.hex, [seg]);
    } else if (parsed.kind === 'texture') {
      let set = materialCells.get(parsed.key);
      if (!set) {
        set = new Set();
        materialCells.set(parsed.key, set);
      }
      set.add(key);
    }
  }
  // Von niedrig nach hoch gerendert — höhere Priorität überdeckt die
  // Übergangszone dort, wo zwei Materialien aufeinandertreffen (siehe
  // TILE_MATERIAL_BY_KEY.prio und "Autotiling ohne Kantenkunst" im Plan).
  const usedMaterialKeys = [...materialCells.keys()].sort(
    (a, b) => (TILE_MATERIAL_BY_KEY[a]?.prio ?? 0) - (TILE_MATERIAL_BY_KEY[b]?.prio ?? 0),
  );
  // Gleiche Gruppierung für die Einfärbe-Ebene — nur Farbwerte, kein
  // Texturfall, sonst dieselbe Form. Eigene Map, weil sie in einer eigenen
  // <g> ÜBER fillGroups/Gitterlinien gerendert wird (siehe unten).
  const highlightGroups = new Map<string, string[]>();
  for (const [key, value] of Object.entries(highlights)) {
    const parsed = parseTileValue(value);
    if (parsed?.kind !== 'color') continue;
    const [xs, ys] = key.split(',');
    const x = Number(xs) * CELL_PX;
    const y = Number(ys) * CELL_PX;
    const seg = `M${x} ${y}h${CELL_PX}v${CELL_PX}h${-CELL_PX}Z`;
    const list = highlightGroups.get(parsed.hex);
    if (list) list.push(seg);
    else highlightGroups.set(parsed.hex, [seg]);
  }
  return { colorFillGroups, materialCells, usedMaterialKeys, highlightGroups };
}

/** Everything the layer needs inside <defs>: field background, textures, edge filters, masks, noise cloud. */
export function KartenDefs({
  ebenen,
  cols,
  rows,
  seed,
  rauschkante,
  hintergrund = 'var(--map-outer, var(--surface-sunken))',
}: {
  ebenen: KartenEbenen;
  cols: number;
  rows: number;
  seed: number;
  rauschkante: boolean;
  /** Field background; a fixed colour where CSS variables don't exist (a rendered picture). */
  hintergrund?: string;
}) {
  const { usedMaterialKeys, materialCells } = ebenen;
  return (
    <>
      <pattern id="vtt-grid" width={CELL_PX} height={CELL_PX} patternUnits="userSpaceOnUse">
        <rect width={CELL_PX} height={CELL_PX} fill={hintergrund} />
      </pattern>
      {/* Texturen hängen an Zell-Einheiten, nicht Brett-Pixeln — sie
          werden nur innerhalb der skalierten <g> unten referenziert
          (patternUnits="userSpaceOnUse" wertet im Koordinatensystem der
          VERWENDUNG aus, nicht der Definition), wo 1 Einheit = 1 Zelle
          gilt. */}
      {usedMaterialKeys.map((key) => (
        <pattern key={key} id={`tile-tex-${key}`} width={TEX_SPAN_CELLS} height={TEX_SPAN_CELLS} patternUnits="userSpaceOnUse">
          <image href={textureHref(key)} width={TEX_SPAN_CELLS} height={TEX_SPAN_CELLS} preserveAspectRatio="none" />
        </pattern>
      ))}
      {/* Je Material eine Maske: Weichzeichnen + harte Alpha-Schwelle
          stellt die Zellform aus und rundet ihre Ecken — daraus fallen
          Außen-/Innenecken, Einzelfeld-Inseln und Diagonalberührungen
          von selbst, ohne dass irgendwer Kantenkunst zeichnet (siehe
          "Autotiling ohne Kantenkunst" im Plan). `kante: 'hart'`
          überspringt den Filter komplett und rendert pixelgleich zur
          reinen Gitterkante. Bei `natuerlich` sitzt zusätzlich eine
          Turbulenz+Verschiebung dazwischen — abschaltbar über
          `rauschkante` (siehe dortiger Kommentar), dann bleibt nur die
          billige Weichzeichnen+Schwelle-Ausstellung. Am Ende wird die
          bearbeitete Maske mit den Original-Zellen VEREINIGT
          (feComposite operator="over"), sonst könnte die Verschiebung
          die Maske stellenweise nach innen ziehen und der Hintergrund
          bliebe als Lücke sichtbar, wo zwei Materialien sich beide
          zurückziehen — mit der Vereinigung wandert die Kante nur nach
          außen, nie nach innen. */}
      {usedMaterialKeys.map((key) => {
        const kante = TILE_MATERIAL_BY_KEY[key]?.kante ?? 'hart';
        const natuerlich = kante === 'natuerlich' && rauschkante;
        return (
          kante !== 'hart' && (
            <filter
              key={key}
              id={`tile-filter-${key}`}
              x="-25%"
              y="-25%"
              width="150%"
              height="150%"
              colorInterpolationFilters="sRGB"
            >
              <feGaussianBlur in="SourceGraphic" stdDeviation="0.19" result="b" />
              {natuerlich && (
                <>
                  <feTurbulence
                    type="fractalNoise"
                    baseFrequency="0.9"
                    numOctaves={3}
                    seed={(seed * 31 + key.length * 7) % 100}
                    result="n"
                  />
                  <feDisplacementMap in="b" in2="n" scale="0.34" xChannelSelector="R" yChannelSelector="G" result="b" />
                </>
              )}
              <feComponentTransfer in="b" result="gewachsen">
                <feFuncA type="linear" slope={12} intercept={-5.2} />
              </feComponentTransfer>
              <feComposite in="gewachsen" in2="SourceGraphic" operator="over" />
            </filter>
          )
        );
      })}
      {usedMaterialKeys.map((key) => {
        const kante = TILE_MATERIAL_BY_KEY[key]?.kante ?? 'hart';
        const cellPath = [...(materialCells.get(key) ?? [])]
          .map((c) => {
            const [x, y] = c.split(',');
            return `M${x} ${y}h1v1h-1Z`;
          })
          .join('');
        return (
          <mask key={key} id={`tile-mask-${key}`} maskUnits="userSpaceOnUse" x={-1} y={-1} width={cols + 2} height={rows + 2} style={{ maskType: 'alpha' }}>
            <g filter={kante === 'hart' ? undefined : `url(#tile-filter-${key})`}>
              <path d={cellPath} fill="#fff" />
            </g>
          </mask>
        );
      })}
      {/* Grobe, brettweite Rauschwolke (multiply-Verblendung) — hat mit
          den Zellen nichts zu tun und bricht deshalb genau das, was von
          der Musterwiederholung übrig bleibt: den Eindruck
          gleichmäßiger Helligkeit über die Fläche. */}
      <filter id="tile-wolke" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.055" numOctaves={4} seed={seed % 100} />
        <feColorMatrix type="matrix" values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  .8 .8 .8 0 -.35" />
      </filter>
    </>
  );
}

/** Textured and colour-painted fields, below the grid lines. */
export function KartenBoden({ ebenen, cols, rows }: { ebenen: KartenEbenen; cols: number; rows: number }) {
  const { usedMaterialKeys, colorFillGroups } = ebenen;
  return (
    <>
      {/* Zell-Einheiten-Raum: 1 lokale Einheit wird zu CELL_PX Brett-
          Pixeln — genau das Koordinatensystem, in dem der Prototyp
          (Texturen.html) seine Filter-Konstanten kalibriert hat, ohne sie
          umrechnen zu müssen. Kamera/Zoom/Marken bleiben unangetastet in
          Brett-Pixeln, außerhalb dieser <g>. */}
      <g transform={`scale(${CELL_PX})`}>
        {usedMaterialKeys.map((key) => (
          <g key={key} mask={`url(#tile-mask-${key})`}>
            <rect x={-1} y={-1} width={cols + 2} height={rows + 2} fill={`url(#tile-tex-${key})`} />
          </g>
        ))}
        {usedMaterialKeys.length > 0 && (
          <rect x={0} y={0} width={cols} height={rows} filter="url(#tile-wolke)" style={{ mixBlendMode: 'multiply' }} opacity={0.55} />
        )}
      </g>

      {[...colorFillGroups].map(([fill, segs]) => (
        <path key={fill} d={segs.join('')} fill={fill} />
      ))}
    </>
  );
}

/** The tint layer: above fields, grid and images, below tokens. */
export function KartenHervorhebungen({ ebenen }: { ebenen: KartenEbenen }) {
  const { highlightGroups } = ebenen;
  return (
    <>
      {[...highlightGroups].map(([fill, segs]) => (
        <path key={fill} d={segs.join('')} fill={fill} />
      ))}
    </>
  );
}
