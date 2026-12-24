// World map image: cutting an upload into a tile pyramid, storing it, and
// reading single tiles back.
//
// Pyramid layout (what the client's Leaflet TileLayer expects): zoom levels
// 0..maxZoom, where maxZoom shows the original 1:1 and every level below
// halves it. Tiles are numbered x/y from the top-left of the scaled image,
// 256 px square; tiles on the right/bottom edge are padded with transparency
// to full size (Leaflet draws every tile at tileSize, so a smaller edge tile
// would be stretched).
//
// Storage: helden-assets.db, owner_type 'map', owner_id = maps.id.
//   rolle 'original'                     the uploaded file, unchanged
//   rolle 'kachel:<version>:<z>/<x>/<y>' one WebP tile
// A new upload writes its tiles under a new version FIRST, then points the
// map row at it, then drops the old version. If anything fails half-way, the
// map keeps showing the old, complete pyramid.
import sharp from 'sharp';
import { assetsDb } from '../assets/db.js';
import { einzelAsset, legeAssetAn, loescheAssetsMitRolle, setzeEinzelAsset } from '../assets/store.js';
import { db } from '../db.js';

export const KACHEL_GROESSE = 256;
/** Larger images are refused: 16k per side is far beyond any hand-drawn map. */
export const MAX_KANTE = 16384;

export interface Kachel {
  z: number;
  x: number;
  y: number;
  data: Buffer;
}

export interface Pyramide {
  breite: number;
  hoehe: number;
  maxZoom: number;
  kacheln: Kachel[];
}

export class KartenBildFehler extends Error {}

/** Smallest zoom count so that the original fits into 2^maxZoom tiles per side. */
export function maxZoomFuer(breite: number, hoehe: number): number {
  return Math.max(0, Math.ceil(Math.log2(Math.max(breite, hoehe) / KACHEL_GROESSE)));
}

/** Cuts an image into the full pyramid. Pure apart from CPU: stores nothing. */
export async function schneideKacheln(bild: Buffer): Promise<Pyramide> {
  const meta = await sharp(bild)
    .metadata()
    .catch(() => {
      throw new KartenBildFehler('Die Datei ist kein lesbares Bild.');
    });
  // Respect EXIF rotation, so a photographed map isn't sideways.
  const gedreht = (meta.orientation ?? 1) >= 5;
  const breite = gedreht ? meta.height : meta.width;
  const hoehe = gedreht ? meta.width : meta.height;
  if (!breite || !hoehe) throw new KartenBildFehler('Die Bildgröße ließ sich nicht bestimmen.');
  if (breite > MAX_KANTE || hoehe > MAX_KANTE) {
    throw new KartenBildFehler(`Das Bild ist zu groß (höchstens ${MAX_KANTE} Pixel pro Seite).`);
  }

  // Decode once to raw RGBA; every level is resized from the original, not
  // from the level above, so quality doesn't degrade step by step.
  // sharp's own default pixel limit (16383²) sits just below MAX_KANTE², so
  // a full-size square map would fail here with a 500 instead of passing.
  const original = await sharp(bild, { limitInputPixels: MAX_KANTE * MAX_KANTE }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const maxZoom = maxZoomFuer(breite, hoehe);
  const kacheln: Kachel[] = [];

  for (let z = maxZoom; z >= 0; z--) {
    const faktor = 2 ** (z - maxZoom);
    const w = Math.max(1, Math.round(breite * faktor));
    const h = Math.max(1, Math.round(hoehe * faktor));
    const ebene =
      z === maxZoom
        ? original
        : await sharp(original.data, { raw: original.info })
            .resize(w, h, { kernel: 'lanczos3' })
            .raw()
            .toBuffer({ resolveWithObject: true });
    const roh = { raw: ebene.info };
    for (let ty = 0; ty * KACHEL_GROESSE < h; ty++) {
      for (let tx = 0; tx * KACHEL_GROESSE < w; tx++) {
        const left = tx * KACHEL_GROESSE;
        const top = ty * KACHEL_GROESSE;
        const kw = Math.min(KACHEL_GROESSE, w - left);
        const kh = Math.min(KACHEL_GROESSE, h - top);
        const data = await sharp(ebene.data, roh)
          .extract({ left, top, width: kw, height: kh })
          .extend({
            right: KACHEL_GROESSE - kw,
            bottom: KACHEL_GROESSE - kh,
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          })
          .webp({ quality: 82, alphaQuality: 90, effort: 4 })
          .toBuffer();
        kacheln.push({ z, x: tx, y: ty, data });
      }
    }
  }
  return { breite, hoehe, maxZoom, kacheln };
}

const kachelRolle = (version: number, z: number, x: number, y: number) => `kachel:${version}:${z}/${x}/${y}`;

/** One tile's bytes, or null. */
export function ladeKachel(mapId: number, version: number, z: number, x: number, y: number): Buffer | null {
  return einzelAsset('map', mapId, kachelRolle(version, z, x, y))?.data ?? null;
}

interface KartenZeile {
  id: number;
  breite: number;
  hoehe: number;
  kachel_version: number;
}

/** Thrown when a re-upload has other dimensions while places already sit on the map. */
export class KartenMasseGeaendert extends Error {
  constructor(
    readonly alt: { breite: number; hoehe: number },
    readonly neu: { breite: number; hoehe: number },
  ) {
    super(
      `Das neue Bild ist ${neu.breite}×${neu.hoehe} Pixel groß, das bisherige ${alt.breite}×${alt.hoehe}. ` +
        'Die gesetzten Orte würden verrutschen; ein neues Bild muss dieselben Maße haben.',
    );
  }
}

// One upload per map at a time: two overlapping uploads would race for the
// same next version number.
const laufend = new Set<number>();

/**
 * Replaces a map's image: cuts the pyramid, stores tiles and original, then
 * switches the map row to the new version and drops the old tiles.
 */
export async function speichereKartenbild(
  mapId: number,
  bild: Buffer,
  mime: string,
  uploader: { id: number; name: string },
  /**
   * Place plans (phase 2): the picture is rendered from the plan at a fixed
   * px per field, so a grown grid keeps every place where it was (the origin
   * is the top-left field) and the size may change; the scale comes with it.
   */
  plan?: { kmProPx: number },
): Promise<{ breite: number; hoehe: number; maxZoom: number; kachelVersion: number; kacheln: number }> {
  if (laufend.has(mapId)) throw new KartenBildFehler('Für diese Karte läuft schon ein Upload.');
  laufend.add(mapId);
  try {
    const karte = db.prepare('SELECT id, breite, hoehe, kachel_version FROM maps WHERE id = ?').get(mapId) as
      | KartenZeile
      | undefined;
    if (!karte) throw new KartenBildFehler('Karte nicht gefunden.');

    const pyramide = await schneideKacheln(bild);

    const hatOrte = !!db.prepare('SELECT 1 FROM map_places WHERE map_id = ? AND geloescht_at IS NULL LIMIT 1').get(mapId);
    const masseAnders = karte.breite > 0 && (karte.breite !== pyramide.breite || karte.hoehe !== pyramide.hoehe);
    if (hatOrte && masseAnders && !plan) {
      throw new KartenMasseGeaendert(
        { breite: karte.breite, hoehe: karte.hoehe },
        { breite: pyramide.breite, hoehe: pyramide.hoehe },
      );
    }

    const assets = assetsDb();
    if (!assets) throw new KartenBildFehler('Die Bilddatenbank ist nicht erreichbar.');
    const version = karte.kachel_version + 1;

    // 1. New tiles + original, all or nothing.
    assets.transaction(() => {
      for (const k of pyramide.kacheln) {
        legeAssetAn({
          ownerType: 'map',
          ownerId: mapId,
          rolle: kachelRolle(version, k.z, k.x, k.y),
          titel: `kachel-${k.z}-${k.x}-${k.y}`,
          mime: 'image/webp',
          data: k.data,
          breite: KACHEL_GROESSE,
          hoehe: KACHEL_GROESSE,
          uploaderUserId: uploader.id,
          uploaderName: uploader.name,
        });
      }
      setzeEinzelAsset('original', {
        ownerType: 'map',
        ownerId: mapId,
        titel: 'weltkarte-original',
        mime,
        data: bild,
        breite: pyramide.breite,
        hoehe: pyramide.hoehe,
        uploaderUserId: uploader.id,
        uploaderName: uploader.name,
      });
    })();

    // 2. Point the map at them.
    db.prepare(
      `UPDATE maps SET breite = ?, hoehe = ?, max_zoom = ?, kachel_groesse = ?, kachel_version = ?,
                       km_pro_px = CASE WHEN ? THEN ? ELSE km_pro_px END, updated_at = datetime('now') WHERE id = ?`,
    ).run(pyramide.breite, pyramide.hoehe, pyramide.maxZoom, KACHEL_GROESSE, version, plan ? 1 : 0, plan?.kmProPx ?? null, mapId);

    // 3. Only now drop older pyramids.
    loescheAssetsMitRolle('map', mapId, 'kachel:', `kachel:${version}:`);

    return {
      breite: pyramide.breite,
      hoehe: pyramide.hoehe,
      maxZoom: pyramide.maxZoom,
      kachelVersion: version,
      kacheln: pyramide.kacheln.length,
    };
  } finally {
    laufend.delete(mapId);
  }
}
