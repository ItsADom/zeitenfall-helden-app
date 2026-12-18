// Outlines of the body types for the Körper tab (koerper.ts), as SVG paths.
//
// Pure data, no DOM: each part's reference box is computed from its own path
// numbers (every point incl. bezier controls), so it is exactly the same in
// every browser and at every size — a stored (u, v) lands on the same spot
// wherever it is drawn. The box is only a coordinate frame, not a tight fit.
//
// Humanoid shapes are generated from a handful of measurements, so the three
// humanoid body types cost one parameter set each. The quadruped is drawn
// facing left; its right side is the mirror image.
import type { KoerperAnsicht, KoerperForm } from './koerper.js';
import { teilZone } from './koerper.js';

export interface TeilBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface KoerperTeilForm {
  teil: string;
  zone: string;
  d: string;
  /** Far-side limb of a side view: drawn behind, a shade darker. */
  fern: boolean;
  box: TeilBox;
}

export interface KoerperBild {
  breite: number;
  hoehe: number;
  /** In drawing order (back to front). */
  teile: KoerperTeilForm[];
  /** Non-interactive detail strokes (collarbones, spine, eye …). */
  details: string[];
}

const TOKEN = /[MLCQZ]|-?\d*\.?\d+(?:e-?\d+)?/g;

/** Box over every coordinate pair of an absolute M/L/C/Q path. */
export function pfadBox(d: string): TeilBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const nums = (d.match(TOKEN) ?? []).filter((t) => !/[A-Z]/.test(t)).map(Number);
  for (let i = 0; i + 1 < nums.length; i += 2) {
    minX = Math.min(minX, nums[i]);
    maxX = Math.max(maxX, nums[i]);
    minY = Math.min(minY, nums[i + 1]);
    maxY = Math.max(maxY, nums[i + 1]);
  }
  return { x: minX, y: minY, w: Math.max(maxX - minX, 1), h: Math.max(maxY - minY, 1) };
}

/** Mirrors every x of an absolute M/L/C/Q path at the vertical centre line of width `breite`. */
export function spiegelPfad(d: string, breite: number): string {
  let pair = 0;
  return (d.match(TOKEN) ?? [])
    .map((t) => {
      if (/[A-Z]/.test(t)) {
        pair = 0;
        return t;
      }
      const out = pair % 2 === 0 ? String(Math.round((breite - Number(t)) * 10) / 10) : t;
      pair++;
      return out;
    })
    .join(' ');
}

export const aufBild = (box: TeilBox, u: number, v: number) => ({ x: box.x + u * box.w, y: box.y + v * box.h });
export const vonBild = (box: TeilBox, x: number, y: number) => ({ u: (x - box.x) / box.w, v: (y - box.y) / box.h });

const f = (n: number) => (Math.round(n * 10) / 10).toString();
const P = (x: number, y: number) => `${f(x)} ${f(y)}`;

/** Ellipse as four cubic beziers (absolute only, so pfadBox/spiegelPfad can read it). */
function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  const k = 0.5523;
  return (
    `M${P(cx - rx, cy)} C${P(cx - rx, cy - ry * k)} ${P(cx - rx * k, cy - ry)} ${P(cx, cy - ry)} ` +
    `C${P(cx + rx * k, cy - ry)} ${P(cx + rx, cy - ry * k)} ${P(cx + rx, cy)} ` +
    `C${P(cx + rx, cy + ry * k)} ${P(cx + rx * k, cy + ry)} ${P(cx, cy + ry)} ` +
    `C${P(cx - rx * k, cy + ry)} ${P(cx - rx, cy + ry * k)} ${P(cx - rx, cy)} Z`
  );
}

interface Masse {
  hy: number; hrx: number; hry: number; nw: number; sh: number; s: number; aw: number;
  wa: number; w: number; hip: number; h: number; cr: number;
  wristY: number; wristW: number; armOut: number; elbowY: number; handLen: number;
  kneeY: number; kx: number; kw: number; ankleY: number; ax: number; aw2: number; footH: number;
}

const MASSE: Record<Exclude<KoerperForm, 'vierbeiner'>, Masse> = {
  schlank: { hy: 40, hrx: 15, hry: 19, nw: 6.5, sh: 74, s: 35, aw: 12, wa: 152, w: 22, hip: 186, h: 30, cr: 212, wristY: 202, wristW: 5.5, armOut: 8, elbowY: 140, handLen: 26, kneeY: 300, kx: 16, kw: 10.5, ankleY: 390, ax: 15, aw2: 5.5, footH: 14 },
  kraeftig: { hy: 40, hrx: 17, hry: 20, nw: 10, sh: 78, s: 46, aw: 17, wa: 154, w: 33, hip: 190, h: 37, cr: 216, wristY: 204, wristW: 7.5, armOut: 9, elbowY: 142, handLen: 28, kneeY: 302, kx: 20, kw: 14, ankleY: 390, ax: 19, aw2: 7.5, footH: 15 },
  stammig: { hy: 84, hrx: 18, hry: 21, nw: 10, sh: 120, s: 46, aw: 17, wa: 196, w: 37, hip: 228, h: 39, cr: 250, wristY: 236, wristW: 8, armOut: 7, elbowY: 180, handLen: 25, kneeY: 318, kx: 21, kw: 15, ankleY: 384, ax: 20, aw2: 9, footH: 17 },
};

function mensch(m: Masse, ansicht: KoerperAnsicht): KoerperBild {
  const cx = 100;
  const vorne = ansicht === 'vorne';
  const { hy, hrx, hry, nw, sh, s, aw, wa, w, hip, h, cr, wristY, wristW, armOut, elbowY, handLen, kneeY, kx, kw, ankleY, ax, aw2, footH } = m;
  // Character side of the part drawn on the viewer's left (sg = -1) / right (+1).
  const seite = (sg: number) => (vorne ? (sg < 0 ? 'r' : 'l') : sg < 0 ? 'l' : 'r');
  const teile: { teil: string; d: string }[] = [];
  const details: string[] = [];

  teile.push({ teil: 'hals', d:
    `M${P(cx - nw + 1, hy + hry * 0.6)} C${P(cx - nw, sh - 14)} ${P(cx - nw, sh - 8)} ${P(cx - nw, sh - 5)} L${P(cx + nw, sh - 5)} C${P(cx + nw, sh - 8)} ${P(cx + nw, sh - 14)} ${P(cx + nw - 1, hy + hry * 0.6)} Z` });
  const apx = s - aw * 0.75;
  const apy = sh + aw + 6;
  teile.push({ teil: 'torso', d:
    `M${P(cx - nw, sh - 5)} C${P(cx - nw - 8, sh - 2)} ${P(cx - s + 6, sh - 4)} ${P(cx - s, sh + 3)} L${P(cx - apx, apy)} ` +
    `C${P(cx - apx, apy + 24)} ${P(cx - w - 2, wa - 30)} ${P(cx - w, wa)} L${P(cx + w, wa)} ` +
    `C${P(cx + w + 2, wa - 30)} ${P(cx + apx, apy + 24)} ${P(cx + apx, apy)} L${P(cx + s, sh + 3)} ` +
    `C${P(cx + s - 6, sh - 4)} ${P(cx + nw + 8, sh - 2)} ${P(cx + nw, sh - 5)} Z` });
  teile.push({ teil: 'guertel', d:
    `M${P(cx - w, wa)} C${P(cx - w - 3, wa + 12)} ${P(cx - h, hip - 14)} ${P(cx - h, hip)} L${P(cx, cr)} L${P(cx + h, hip)} ` +
    `C${P(cx + h, hip - 14)} ${P(cx + w + 3, wa + 12)} ${P(cx + w, wa)} Z` });

  const beine: typeof teile = [];
  const fuesse: typeof teile = [];
  const arme: typeof teile = [];
  const haende: typeof teile = [];
  for (const sg of [-1, 1]) {
    const X = (dx: number) => cx + sg * dx;
    const sd = seite(sg);
    beine.push({ teil: `bein-${sd}`, d:
      `M${P(X(h), hip)} C${P(X(h + 3), hip + 40)} ${P(X(kx + kw + 1), kneeY - 40)} ${P(X(kx + kw), kneeY)} ` +
      `C${P(X(kx + kw + 3), kneeY + 30)} ${P(X(ax + aw2 + 2), ankleY - 45)} ${P(X(ax + aw2), ankleY)} L${P(X(ax - aw2), ankleY)} ` +
      `C${P(X(ax - aw2 - 1), ankleY - 50)} ${P(X(kx - kw), kneeY + 30)} ${P(X(kx - kw), kneeY)} ` +
      `C${P(X(kx - kw), kneeY - 40)} ${P(X(3), cr + 20)} ${P(X(1.5), cr)} Z` });
    fuesse.push({ teil: `fuss-${sd}`, d:
      `M${P(X(ax + aw2), ankleY)} C${P(X(ax + aw2 + 2), ankleY + footH * 0.6)} ${P(X(ax + aw2 + 4), ankleY + footH)} ${P(X(ax + 2), ankleY + footH)} ` +
      `L${P(X(ax - aw2 - 2), ankleY + footH)} C${P(X(ax - aw2 - 3), ankleY + footH * 0.5)} ${P(X(ax - aw2), ankleY + 4)} ${P(X(ax - aw2), ankleY)} Z` });
    const ex = s + armOut * 0.4 + aw * 0.1;
    const exo = ex + aw * 0.42;
    const exi = ex - aw * 0.42;
    const wx = s + armOut;
    const wxo = wx + wristW;
    const wxi = wx - wristW;
    arme.push({ teil: `arm-${sd}`, d:
      `M${P(X(s), sh + 3)} C${P(X(s + aw * 0.5), sh)} ${P(X(s + aw * 0.65), sh + aw * 0.5)} ${P(X(s + aw * 0.55), sh + aw * 1.1)} ` +
      `C${P(X(exo + 1), sh + aw * 2.2)} ${P(X(exo), elbowY - 15)} ${P(X(exo), elbowY)} ` +
      `C${P(X(exo), elbowY + 25)} ${P(X(wxo + 1), wristY - 20)} ${P(X(wxo), wristY)} L${P(X(wxi), wristY)} ` +
      `C${P(X(wxi - 1), wristY - 25)} ${P(X(exi), elbowY + 20)} ${P(X(exi), elbowY)} ` +
      `C${P(X(exi), elbowY - 20)} ${P(X(apx - 1), apy + 15)} ${P(X(apx), apy)} Z` });
    haende.push({ teil: `hand-${sd}`, d:
      `M${P(X(wxo), wristY)} C${P(X(wxo + 3), wristY + handLen * 0.5)} ${P(X(wxo + 1), wristY + handLen)} ${P(X(wx), wristY + handLen)} ` +
      `C${P(X(wxi - 2), wristY + handLen)} ${P(X(wxi - 2), wristY + handLen * 0.4)} ${P(X(wxi), wristY)} Z` });

    if (vorne) {
      details.push(`M${P(X(nw + 2), sh + 3)} Q${P(X(s * 0.55), sh + 8)} ${P(X(s - 5), sh + 5)}`);
      details.push(`M${P(X(s * 0.62), sh + aw + 14)} Q${P(X(s * 0.3), sh + aw + 26)} ${P(X(3), sh + aw + 18)}`);
      details.push(`M${P(X(kx + kw * 0.5), kneeY + 3)} Q${P(X(kx), kneeY + 7)} ${P(X(kx - kw * 0.5), kneeY + 3)}`);
    } else {
      details.push(`M${P(X(6), sh + 16)} Q${P(X(s * 0.75), sh + 8)} ${P(X(s * 0.62), sh + aw + 26)}`);
      details.push(`M${P(X(h - 2), hip + 14)} Q${P(X(h * 0.5), hip + 26)} ${P(X(2), hip + 16)}`);
      details.push(`M${P(X(kx + kw * 0.5), kneeY)} Q${P(X(kx), kneeY - 3)} ${P(X(kx - kw * 0.5), kneeY)}`);
    }
  }
  if (vorne) details.push(ellipse(cx, (wa + hip) / 2 - 6, 1.3, 1.3));
  else details.push(`M${P(cx, sh + 4)} L${P(cx, wa + 8)}`);

  teile.push(...beine, ...fuesse, ...arme, ...haende);
  teile.push({ teil: 'kopf', d: ellipse(cx, hy, hrx, hry) });
  return {
    breite: 200,
    hoehe: 420,
    teile: teile.map((t) => ({ ...t, zone: teilZone(ansicht, t.teil), fern: false, box: pfadBox(t.d) })),
    details,
  };
}

// Quadruped, left side (head to the left). `nah`/`fern` = the side facing the
// viewer / the far side; resolved to l/r per view below.
const VIERBEINER: { teil: string; d: string }[] = [
  { teil: 'vb-fern', d: 'M116 110 C126 108 134 112 134 122 L132 168 L136 178 C136 182 120 182 120 178 L122 170 L118 130 Z' },
  { teil: 'hb-fern', d: 'M214 100 C232 100 248 112 246 128 L236 148 L244 170 L248 178 C248 182 232 182 232 178 L232 172 L222 150 Z' },
  { teil: 'schwanz', d: 'M246 80 C262 84 278 100 284 124 C286 132 280 136 276 130 C268 112 256 100 244 96 Z' },
  { teil: 'hals', d: 'M60 60 C70 52 88 56 100 66 L106 120 C95 118 82 104 72 92 C66 82 60 72 60 60 Z' },
  { teil: 'rumpf', d: 'M92 72 C120 60 190 62 228 70 C250 76 256 100 248 118 C240 132 220 134 205 128 C170 136 130 138 105 130 C88 124 82 100 92 72 Z' },
  { teil: 'vb-nah', d: 'M100 110 C112 108 122 112 122 124 L118 172 L122 182 C122 186 104 186 104 182 L108 174 L104 132 C100 124 98 116 100 110 Z' },
  { teil: 'hb-nah', d: 'M200 96 C224 94 244 108 240 128 C236 140 226 144 222 150 L230 172 L234 182 C234 186 216 186 216 182 L218 176 L206 150 C196 140 190 118 200 96 Z' },
  { teil: 'kopf', d: 'M22 76 C22 70 30 66 42 64 L50 50 L54 38 L62 50 C70 50 78 56 80 66 C82 78 74 88 62 90 C50 92 36 88 26 84 C22 82 20 79 22 76 Z' },
];
const VIERBEINER_DETAILS = [ellipse(51.6, 70, 1.6, 1.6), 'M24 80 Q34 84 44 82', 'M150 120 Q170 126 196 120'];

function vierbeiner(ansicht: KoerperAnsicht): KoerperBild {
  const breite = 300;
  const spiegeln = ansicht === 'rechts';
  const nah = spiegeln ? 'r' : 'l';
  const fern = spiegeln ? 'l' : 'r';
  const teile = VIERBEINER.map((t) => {
    const teil = t.teil.replace('-nah', `-${nah}`).replace('-fern', `-${fern}`);
    const d = spiegeln ? spiegelPfad(t.d, breite) : t.d;
    return { teil, d, zone: teilZone(ansicht, teil), fern: t.teil.endsWith('-fern'), box: pfadBox(d) };
  });
  return { breite, hoehe: 200, teile, details: VIERBEINER_DETAILS.map((d) => (spiegeln ? spiegelPfad(d, breite) : d)) };
}

export function koerperBild(form: KoerperForm, ansicht: KoerperAnsicht): KoerperBild {
  return form === 'vierbeiner' ? vierbeiner(ansicht) : mensch(MASSE[form], ansicht);
}
