// Typed calls to /api/weltkarte (server/src/weltkarte/router.ts).
//
// Every place-level call carries the group the viewer LOOKS AS (`gruppe`):
// a player always names one; the GM names one for the read-only preview and
// none for the full view. The server decides from that what to send.
import type { EbenenGeltung, EintragKategorie, FormArt, FormStufe, KartenEbene, KartenOrt, OrtTyp, PlanDaten, ZeilenStufe } from 'shared';
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../api';

export interface KartenGruppe {
  id: number;
  name: string;
}

export interface KarteInfo {
  id: number;
  name: string;
  breite: number;
  hoehe: number;
  kachelGroesse: number;
  maxZoom: number;
  kachelVersion: number;
  kmProPx: number | null;
  /** The place it hangs on; null = top-level map. */
  ortId: number | null;
  /** Owner group; null = GM map. */
  gruppeId: number | null;
  art: 'bild' | 'plan';
  entwurf: boolean;
  sort: number;
  /** In the map list, for sub-maps: the map their place lies on. */
  elternId: number | null;
  /** In the map list, for sub-maps: the place's name as this view knows it. */
  ortName: string | null;
  /** GM full view only: the fixed groups that see this map (for the lens). */
  sichtbarFuer?: number[];
}

/** Whose eyes the map is seen through: null = GM full view (a GM always uses null; the lens is client-side). */
export type Ansicht = number | null;

const BASIS = '/api/weltkarte';
const mitGruppe = (pfad: string, gruppe: Ansicht) => (gruppe === null ? pfad : `${pfad}?gruppe=${gruppe}`);

type OrtAntwort = { ort: KartenOrt | null };

export const ladeGruppen = () => apiGet<{ gruppen: KartenGruppe[] }>(`${BASIS}/gruppen`).then((r) => r.gruppen);
/** The maps this view may see (sub-maps depend on the group's places). */
export const ladeKarten = (gruppe: Ansicht) =>
  apiGet<{ karten: KarteInfo[] }>(mitGruppe(`${BASIS}/karten`, gruppe)).then((r) => r.karten);
export const legeKarteAn = (name: string) =>
  apiPost<{ karte: KarteInfo }>(`${BASIS}/karten`, { name }).then((r) => r.karte);
export const aendereKarte = (
  id: number,
  gruppe: Ansicht,
  daten: { name?: string; kmProPx?: number | null; entwurf?: boolean },
) => apiPatch<{ karte: KarteInfo }>(mitGruppe(`${BASIS}/karten/${id}`, gruppe), daten).then((r) => r.karte);
export const loescheKarte = (id: number, gruppe: Ansicht) => apiDelete(mitGruppe(`${BASIS}/karten/${id}`, gruppe));

/** A new picture map on a place; the GM's full view makes a draft, a player a group map. */
export const legeUnterkarteAn = (ortId: number, gruppe: Ansicht, name: string) =>
  apiPost<{ karte: KarteInfo }>(mitGruppe(`${BASIS}/orte/${ortId}/karten`, gruppe), { name }).then((r) => r.karte);
/** New order of the maps on a place that this view may edit. */
/** GM only: the order of the top-level maps (continents, planes, …); names all of them. */
export const ordneHauptkarten = (ids: number[]) => apiPut(`${BASIS}/karten/reihenfolge`, { ids });
export const ordneKarten = (ortId: number, gruppe: Ansicht, ids: number[]) =>
  apiPut(mitGruppe(`${BASIS}/orte/${ortId}/karten/reihenfolge`, gruppe), { ids });

/** Raw image upload; the server cuts the tile pyramid, which takes a few seconds. */
export async function ladeKartenbildHoch(id: number, gruppe: Ansicht, datei: File): Promise<KarteInfo> {
  const res = await fetch(mitGruppe(`${BASIS}/karten/${id}/bild`, gruppe), {
    method: 'PUT',
    headers: { 'Content-Type': datei.type },
    body: datei,
    credentials: 'same-origin',
  });
  const body = (await res.json().catch(() => ({}))) as { karte?: KarteInfo; error?: string };
  if (!res.ok || !body.karte) throw new ApiError(res.status, body.error ?? res.statusText, body);
  return body.karte;
}

export const kachelUrl = (k: KarteInfo) => `${BASIS}/karten/${k.id}/kacheln/${k.kachelVersion}/{z}/{x}/{y}`;

export const ladeOrte = (karteId: number, gruppe: Ansicht) =>
  apiGet<{ orte: KartenOrt[] }>(mitGruppe(`${BASIS}/karten/${karteId}/orte`, gruppe)).then((r) => r.orte);

/** Drawn layers (phase 4, server/src/weltkarte/ebenen.ts): a player gets their timeline, the GM everything. */
export const ladeEbenen = (karteId: number, gruppe: Ansicht) =>
  apiGet<{ ebenen: KartenEbene[] }>(mitGruppe(`${BASIS}/karten/${karteId}/ebenen`, gruppe)).then((r) => r.ebenen);

// Layer writes (GM). Each answers with the whole layer as the GM sees it.
type EbeneAntwort = { ebene: KartenEbene };
/** `zeitlinie`: made under that group's lens, the layer concerns only that group. */
export const legeEbeneAn = (karteId: number, name: string, zeitlinie: number | null) =>
  apiPost<EbeneAntwort>(`${BASIS}/karten/${karteId}/ebenen`, { name, zeitlinie }).then((r) => r.ebene);
/** Which groups the layer concerns: all at once, or one group without touching the others. */
export const setzeEbenenGeltung = (ebeneId: number, g: EbenenGeltung) =>
  apiPut<EbeneAntwort>(`${BASIS}/ebenen/${ebeneId}/gilt`, g).then((r) => r.ebene);
export const setzeEbeneGilt = (ebeneId: number, gruppeId: number, gilt: boolean) =>
  apiPut<EbeneAntwort>(`${BASIS}/ebenen/${ebeneId}/gilt/${gruppeId}`, { gilt }).then((r) => r.ebene);
export const legeLegendeAn = (ebeneId: number, daten: { name: string; farbe: string }) =>
  apiPost<EbeneAntwort>(`${BASIS}/ebenen/${ebeneId}/legende`, daten).then((r) => r.ebene);
/** Same, with the new entry's id picked out (the server answers with the whole layer). */
export async function legeLegendeAnMitId(ebene: KartenEbene, daten: { name: string; farbe: string }) {
  const vorher = new Set(ebene.legende.map((l) => l.id));
  const neu = await legeLegendeAn(ebene.id, daten);
  // Highest id: another GM may have added one since `ebene` was loaded.
  const ids = neu.legende.filter((l) => !vorher.has(l.id)).map((l) => l.id);
  return { ebene: neu, id: ids.length ? Math.max(...ids) : null };
}
export const loescheLegende = (legendeId: number) =>
  apiDelete<EbeneAntwort>(`${BASIS}/legende/${legendeId}`).then((r) => r.ebene);
/** `zeitlinie`: the group whose timeline alone gets the shape; null = canon. */
export const legeFormAn = (
  ebeneId: number,
  daten: {
    art: FormArt;
    punkte: { x: number; y: number }[];
    name: string;
    legendeId: number | null;
    fuerAlleStufe: FormStufe | null;
    zeitlinie: number | null;
    /** Neighbours that get a snapped corner inserted on their edge (same transaction). */
    nachbarn?: { id: number; punkte: { x: number; y: number }[] }[];
  },
) => apiPost<EbeneAntwort & { formId: number }>(`${BASIS}/ebenen/${ebeneId}/formen`, daten);

export interface FormPatch {
  id: number;
  punkte?: { x: number; y: number }[];
  name?: string | null;
  legendeId?: number | null;
  fuerAlleStufe?: FormStufe | null;
}
/** Several shapes of one layer in one transaction; under `zeitlinie` the changes become that group's deviations. */
export const aendereFormen = (ebeneId: number, zeitlinie: number | null, formen: FormPatch[]) =>
  apiPatch<EbeneAntwort>(`${BASIS}/ebenen/${ebeneId}/formen`, { zeitlinie, formen }).then((r) => r.ebene);
/** Canon: soft delete. Under `zeitlinie`: the shape no longer exists in that group's world. */
export const loescheForm = (formId: number, zeitlinie: number | null) =>
  apiDelete<EbeneAntwort>(`${BASIS}/formen/${formId}${zeitlinie === null ? '' : `?zeitlinie=${zeitlinie}`}`).then((r) => r.ebene);
export type KanonFeld = 'punkte' | 'name' | 'legende' | 'ungueltig';
/** „Zurück zum Kanon": drops the group's deviations (all, or the fields named). */
export const formZumKanon = (formId: number, gruppeId: number, felder?: KanonFeld[]) =>
  apiDelete<EbeneAntwort>(`${BASIS}/formen/${formId}/zeitlinie/${gruppeId}`, felder ? { felder } : undefined).then((r) => r.ebene);
/** What a group knows of a shape; null = as „für alle" says. */
export const setzeFormStufe = (formId: number, gruppeId: number, stufe: ZeilenStufe | null) =>
  apiPut<EbeneAntwort>(`${BASIS}/formen/${formId}/gruppen/${gruppeId}`, { stufe }).then((r) => r.ebene);
export const aendereEbene = (ebeneId: number, name: string) =>
  apiPatch<EbeneAntwort>(`${BASIS}/ebenen/${ebeneId}`, { name }).then((r) => r.ebene);
export const loescheEbene = (ebeneId: number) => apiDelete<{ ok: true }>(`${BASIS}/ebenen/${ebeneId}`);
export const aendereLegende = (legendeId: number, daten: { name?: string; farbe?: string }) =>
  apiPatch<EbeneAntwort>(`${BASIS}/legende/${legendeId}`, daten).then((r) => r.ebene);
export const ordneLegende = (ebeneId: number, ids: number[]) =>
  apiPut<EbeneAntwort>(`${BASIS}/ebenen/${ebeneId}/legende/reihenfolge`, { ids }).then((r) => r.ebene);

/** `aufdecken` (GM only): the group the lens is on, revealed to in the same request. */
export const legeOrtAn = (
  karteId: number,
  gruppe: Ansicht,
  daten: { x: number; y: number; name: string; typ: OrtTyp; aufdecken?: number },
) =>
  apiPost<OrtAntwort>(mitGruppe(`${BASIS}/karten/${karteId}/orte`, gruppe), daten).then((r) => r.ort);

export const aendereOrt = (
  ortId: number,
  gruppe: Ansicht,
  daten: Partial<{ x: number; y: number; name: string; typ: OrtTyp; fuerAlle: boolean }>,
) => apiPatch<OrtAntwort>(mitGruppe(`${BASIS}/orte/${ortId}`, gruppe), daten).then((r) => r.ort);

export const loescheOrt = (ortId: number, gruppe: Ansicht) => apiDelete<{ ok: true }>(mitGruppe(`${BASIS}/orte/${ortId}`, gruppe));

/** GM only: reveal a place to a group, optionally under another name. */
/**
 * A GM place edit in one group's timeline (phase 4, 2b): type and position
 * become that group's deviation, a name becomes its label. The canon stays.
 */
export const aendereOrtInZeitlinie = (
  ortId: number,
  zeitlinie: number,
  daten: Partial<{ x: number; y: number; name: string; typ: OrtTyp }>,
) => apiPatch<OrtAntwort>(`${BASIS}/orte/${ortId}`, { ...daten, zeitlinie }).then((r) => r.ort);
export type OrtKanonFeld = 'typ' | 'lage' | 'eintraege' | 'name';
/** „Zurück zum Kanon"; without `felder`: type, position and invalid entries. */
export const ortZumKanon = (ortId: number, gruppeId: number, felder?: OrtKanonFeld[]) =>
  apiDelete<OrtAntwort>(`${BASIS}/orte/${ortId}/zeitlinie/${gruppeId}`, felder ? { felder } : undefined).then((r) => r.ort);
/** „Gilt nicht für": GM entries of the place that stop or start being true for the group. */
export const setzeEintraegeUngueltig = (ortId: number, gruppeId: number, d: { ungueltig?: number[]; gueltig?: number[] }) =>
  apiPut<OrtAntwort>(`${BASIS}/orte/${ortId}/zeitlinie/${gruppeId}/eintraege`, d).then((r) => r.ort);
export const deckeOrtAuf = (ortId: number, gruppeId: number, label: string) =>
  apiPut<OrtAntwort>(`${BASIS}/orte/${ortId}/aufdeckung/${gruppeId}`, { label }).then((r) => r.ort);
export const verbergeOrt = (ortId: number, gruppeId: number) =>
  apiDelete<OrtAntwort>(`${BASIS}/orte/${ortId}/aufdeckung/${gruppeId}`).then((r) => r.ort);

export interface EintragDaten {
  kategorie: EintragKategorie;
  titel: string;
  text: string;
}

export const legeEintragAn = (ortId: number, gruppe: Ansicht, daten: EintragDaten & { aufdecken?: number }) =>
  apiPost<OrtAntwort>(mitGruppe(`${BASIS}/orte/${ortId}/eintraege`, gruppe), daten).then((r) => r.ort);
export const aendereEintrag = (
  eintragId: number,
  gruppe: Ansicht,
  daten: Partial<EintragDaten & { fuerAlle: boolean }>,
) => apiPatch<OrtAntwort>(mitGruppe(`${BASIS}/eintraege/${eintragId}`, gruppe), daten).then((r) => r.ort);
export const loescheEintrag = (eintragId: number, gruppe: Ansicht) =>
  apiDelete<OrtAntwort>(mitGruppe(`${BASIS}/eintraege/${eintragId}`, gruppe)).then((r) => r.ort);
// GM only, adopting group content: merge a group place into a GM place (the
// answer is the target), turn one into a GM place, adopt a group note.
export const fuehreOrtZusammen = (ortId: number, zielId: number) =>
  apiPost<OrtAntwort>(`${BASIS}/orte/${ortId}/zusammenfuehren`, { ziel: zielId }).then((r) => r.ort);
export const wandleOrtUm = (ortId: number) => apiPost<OrtAntwort>(`${BASIS}/orte/${ortId}/umwandeln`, {}).then((r) => r.ort);
export const uebernimmEintrag = (eintragId: number, daten: EintragDaten) =>
  apiPost<OrtAntwort>(`${BASIS}/eintraege/${eintragId}/uebernehmen`, daten).then((r) => r.ort);

/** GM only: the full set of groups a GM entry is revealed to. */
export const setzeEintragGruppen = (eintragId: number, gruppen: number[]) =>
  apiPut<OrtAntwort>(`${BASIS}/eintraege/${eintragId}/gruppen`, { gruppen }).then((r) => r.ort);

// ── Place plans (phase 2) ────────────────────────────────────────────────────

/** A plan as the world map shows it (no hidden images, no secret labels); null = never saved. */
export const ladePlanDaten = (karteId: number, gruppe: Ansicht) =>
  apiGet<{ plan: PlanDaten | null; pxProFeld: number | null }>(mitGruppe(`${BASIS}/karten/${karteId}/plan`, gruppe));

export const planBildUrl = (karteId: number, gruppe: Ansicht, slug: string) =>
  mitGruppe(`${BASIS}/karten/${karteId}/plan/bilder/${encodeURIComponent(slug)}`, gruppe);

/** Renders the plan's picture here and uploads it ("Bild erneuern"). Editors of the map only. */
export async function erneuerePlanbild(karteId: number, gruppe: Ansicht): Promise<KarteInfo> {
  const { plan, pxProFeld } = await ladePlanDaten(karteId, gruppe);
  if (!plan || !pxProFeld) throw new Error('Der Ortsplan ist noch leer. Er entsteht am Spieltisch über „Als Ortsplan speichern“.');
  // Loaded on demand: the renderer pulls in the VTT's map layer.
  const { renderePlanbild } = await import('./planBild');
  const bild = await renderePlanbild(plan, pxProFeld, (slug) => planBildUrl(karteId, gruppe, slug));
  const res = await fetch(mitGruppe(`${BASIS}/karten/${karteId}/planbild`, gruppe), {
    method: 'PUT',
    headers: { 'Content-Type': bild.type },
    body: bild,
    credentials: 'same-origin',
  });
  const body = (await res.json().catch(() => ({}))) as { karte?: KarteInfo; error?: string };
  if (!res.ok || !body.karte) throw new ApiError(res.status, body.error ?? res.statusText, body);
  return body.karte;
}
