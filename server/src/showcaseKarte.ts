// Draws the showcase region ("Nebelmark") as an SVG and renders it to PNG.
// No text in the picture: the names come from the map's places, and a font
// would make the result depend on the machine.
import sharp from 'sharp';

export const KARTE_BREITE = 2400;
export const KARTE_HOEHE = 1600;

/** Small seeded generator, so every run draws the same map. */
function zufall(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KUESTE = 'M0 0 H330 C300 120 420 190 380 310 S250 460 330 570 S470 690 400 830 S250 960 300 1090 S430 1230 360 1370 S280 1500 330 1600 H0 Z';
export const FLUSS: [number, number][] = [
  [1960, 330], [1800, 470], [1620, 520], [1480, 640], [1330, 700], [1180, 690], [1010, 780], [860, 770], [690, 850], [530, 830], [385, 830],
];

/** Corner cutting: converges on the same curve the river is drawn with. */
export function geglaettet(punkte: [number, number][]): [number, number][] {
  let p = punkte;
  for (let n = 0; n < 3; n++) {
    p = [p[0], ...p.slice(1).flatMap(([bx, by], i): [number, number][] => {
      const [ax, ay] = p[i];
      return [[ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]];
    }), p[p.length - 1]];
  }
  return p;
}

const tanne = (x: number, y: number, s: number) =>
  `<path d="M${x} ${y - 30 * s} l${11 * s} ${17 * s} h${-6 * s} l${10 * s} ${15 * s} h${-30 * s} l${10 * s} ${-15 * s} h${-6 * s} Z" fill="#5f7350" stroke="#3b4630" stroke-width="1.6"/><path d="M${x} ${y + 2 * s} v${7 * s}" stroke="#4c3b27" stroke-width="3"/>`;

const berg = (x: number, y: number, s: number) =>
  `<path d="M${x - 52 * s} ${y} L${x} ${y - 88 * s} L${x + 56 * s} ${y} Z" fill="#cbb994" stroke="#5a4a33" stroke-width="3" stroke-linejoin="round"/>
   <path d="M${x} ${y - 88 * s} L${x + 56 * s} ${y} L${x + 12 * s} ${y} L${x + 14 * s} ${y - 34 * s} Z" fill="#96825f"/>
   <path d="M${x - 18 * s} ${y - 57 * s} L${x} ${y - 88 * s} L${x + 19 * s} ${y - 58 * s} L${x + 6 * s} ${y - 64 * s} L${x - 3 * s} ${y - 54 * s} Z" fill="#f4efe2"/>`;

/** Glyphs on a loose grid inside an ellipse, sorted by y so nearer ones overlap. */
function streue(
  r: () => number, cx: number, cy: number, rx: number, ry: number, dx: number, dy: number,
  frei: (x: number, y: number) => boolean, male: (x: number, y: number, s: number) => string,
): string {
  const teile: string[] = [];
  for (let y = cy - ry; y <= cy + ry; y += dy) {
    for (let x = cx - rx; x <= cx + rx; x += dx) {
      const px = x + (r() - 0.5) * dx * 0.8;
      const py = y + (r() - 0.5) * dy * 0.6;
      if (((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 > 0.75 + r() * 0.3 || !frei(px, py)) continue;
      teile.push(male(Math.round(px), Math.round(py), Math.round((0.8 + r() * 0.45) * 100) / 100));
    }
  }
  return teile.join('');
}

export async function zeichneKarte(orte: readonly { x: number; y: number }[]): Promise<Buffer> {
  const r = zufall(47);
  // Keep the river and the places readable.
  const abstandFluss = (x: number, y: number) =>
    Math.min(...FLUSS.slice(1).map(([bx, by], i) => {
      const [ax, ay] = FLUSS[i];
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
    }));
  const frei = (x: number, y: number) =>
    x > 440 && abstandFluss(x, y) > 48 && orte.every((o) => Math.hypot(o.x - x, o.y - y) > 62);
  const fluss = FLUSS.map(([x, y], i) => {
    if (i === 0) return `M${x} ${y}`;
    const [ax, ay] = FLUSS[i - 1];
    return `Q${ax} ${ay} ${(ax + x) / 2} ${(ay + y) / 2}`;
  }).join(' ') + ` L${FLUSS.at(-1)!.join(' ')}`;
  const wellen = Array.from({ length: 70 }, () => {
    const x = Math.round(r() * 230);
    const y = Math.round(r() * KARTE_HOEHE);
    return `<path d="M${x} ${y} q9 -8 18 0 t18 0" fill="none" stroke="#6d8f97" stroke-width="2.5" opacity=".7"/>`;
  }).join('');
  const moor = streue(r, 1010, 1210, 270, 150, 58, 40, frei, (x, y) =>
    `<path d="M${x - 13} ${y} h26 M${x - 6} ${y - 3} v-12 M${x} ${y - 3} v-17 M${x + 6} ${y - 3} v-11" stroke="#5d6a4a" stroke-width="2.6" fill="none"/>`);
  const huegel = streue(r, 1750, 1230, 380, 210, 125, 78, frei, (x, y, s) =>
    `<path d="M${x - 40 * s} ${y} q${40 * s} ${-46 * s} ${80 * s} 0" fill="#d3c39c" stroke="#7b6a4a" stroke-width="2.6"/>`);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${KARTE_BREITE}" height="${KARTE_HOEHE}">
  <defs>
    <filter id="papier" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".006 .008" numOctaves="5" seed="8"/>
      <feColorMatrix values="0 0 0 0 .42  0 0 0 0 .3  0 0 0 0 .14  .9 0 0 0 -.27"/>
    </filter>
    <filter id="weich" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="26"/></filter>
    <radialGradient id="rand" cx="50%" cy="50%" r="72%"><stop offset=".62" stop-color="#5b3f1c" stop-opacity="0"/><stop offset="1" stop-color="#5b3f1c" stop-opacity=".45"/></radialGradient>
  </defs>
  <rect width="100%" height="100%" fill="#e4d5ae"/>
  <path d="${KUESTE}" fill="none" stroke="#8fb0b2" stroke-width="54" opacity=".35"/>
  <path d="${fluss}" fill="none" stroke="#5b4a30" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${KUESTE}" fill="#a9c3bf" stroke="#5b4a30" stroke-width="5"/>
  ${wellen}
  <path d="${fluss}" fill="none" stroke="#a9c3bf" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
  <ellipse cx="1010" cy="1210" rx="280" ry="150" fill="#8f9a6c" opacity=".4" filter="url(#weich)"/>
  ${moor}${huegel}
  ${streue(r, 1950, 330, 400, 230, 98, 66, (x, y) => y > 165 && x < 2270 && frei(x, y), berg)}
  ${streue(r, 1010, 400, 500, 290, 44, 36, frei, tanne)}
  ${streue(r, 1600, 880, 230, 120, 44, 36, frei, tanne)}
  <g transform="translate(170 1400)" stroke="#5a4326" stroke-width="3" fill="none">
    <circle r="78"/><circle r="66" stroke-width="1.5"/>
    <path d="M0 -112 L15 0 L0 112 L-15 0 Z" fill="#e9dcba"/><path d="M-112 0 L0 -15 L112 0 L0 15 Z" fill="#e9dcba"/><path d="M0 -112 L15 0 H-15 Z" fill="#7a2f25"/>
  </g>
  <rect width="100%" height="100%" filter="url(#papier)" opacity=".5"/>
  <rect width="100%" height="100%" fill="url(#rand)"/>
  <rect x="24" y="24" width="${KARTE_BREITE - 48}" height="${KARTE_HOEHE - 48}" fill="none" stroke="#5a4326" stroke-width="5"/>
  <rect x="38" y="38" width="${KARTE_BREITE - 76}" height="${KARTE_HOEHE - 76}" fill="none" stroke="#5a4326" stroke-width="1.5"/>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
