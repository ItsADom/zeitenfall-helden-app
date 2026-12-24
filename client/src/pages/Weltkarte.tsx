// Weltkarte: the shared world map. The GM designs it, every group keeps its
// own knowledge on it. Concept and decisions: docs/concepts/world-map.md.
//
// Each viewer looks through exactly ONE pair of eyes at a time (`ansicht`):
// a player picks one of their fixed groups; the GM always sees everything
// (null). The server filters by that, so this page never holds anything the
// viewer may not see. The GM can put one group "im Blick" (`blick`): a purely
// visual lens that dims what that group doesn't know, computed from the GM's
// full payload by the same shared rules the server filters with.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  darfEntwurfSetzen,
  darfKarteBearbeiten,
  EINTRAG_KATEGORIEN,
  massstabStufe,
  ORT_TYPEN,
  ortBekannt,
  ortInZeitlinieFuer,
  ortNameFuer,
} from 'shared';
import { ebenenImBlick, flaecheKreuztSich, formenDerZeitlinie, kantenVerknuepfen, MIN_PUNKTE, naechsterTreffer, rasteEin, streckeInPx, streckeText, trefferTest } from 'shared';
import type { GeoForm } from 'shared';
import type { KartenEbene, KartenOrt, OrtTyp } from 'shared';
import { useAuth } from '../App';
import type { Ansicht, KarteInfo, KartenGruppe } from '../weltkarte/api';
import { aendereFormen, aendereKarte, aendereOrt, aendereOrtInZeitlinie, erneuerePlanbild, fuehreOrtZusammen, ladeEbenen, ladeGruppen, ladeKarten, ladeKartenbildHoch, ladeOrte, legeEbeneAn, legeFormAn, legeKarteAn, legeLegendeAnMitId, legeOrtAn, loescheKarte, loescheLegende, ordneHauptkarten, setzeEbeneGilt } from '../weltkarte/api';
import { farbeVon, gruppenFarbe, herkunftKey, herkunftKlassen, istGeheim, typName } from '../weltkarte/darstellung';
import { Detail } from '../weltkarte/Detail';
import { BestaetigenDialog, KartenbildDialog, MassstabDialog, NameDialog, OrtDialog } from '../weltkarte/Dialoge';
import { Glyphe } from '../weltkarte/glyphen';
import { KartenWahl } from '../weltkarte/KartenWahl';
import type { Entwurf, KarteHandle, Linie, Punkt } from '../weltkarte/Karte';
import type { EditorDaten, FormAenderung } from '../weltkarte/formEditor';
import { Karte } from '../weltkarte/Karte';
import type { EtappenPlan, Wegpunkt } from '../weltkarte/Reise';
import { ETAPPEN_FARBEN, neueEtappe, Reise, wegpunktAus } from '../weltkarte/Reise';
import type { Route } from '../weltkarte/routeSpeicher';
import { ladeRoute, merkeRoute } from '../weltkarte/routeSpeicher';
import { useLive } from '../weltkarte/useLive';
import { EbenenLeiste } from '../weltkarte/EbenenLeiste';
import type { Zeichenmodus } from '../weltkarte/EbenenLeiste';
import type { FormDaten } from '../weltkarte/FormDialog';
import { FormDialog } from '../weltkarte/FormDialog';
import { KuerzelLegende } from '../weltkarte/KuerzelLegende';
import { FormMenue } from '../weltkarte/FormMenue';
import type { FormMenueEintrag } from '../weltkarte/FormMenue';
import { FormPanel } from '../weltkarte/FormPanel';
import { anzeigeFormen, ebenenUebersicht } from '../weltkarte/ebenen';
import type { Hervorhebung } from '../weltkarte/ebenen';

// karte: the top-level map (continent …) last shown in this browser; /karte opens it.
const SPEICHER = {
  ansicht: 'weltkarte.ansicht',
  leisteZu: 'weltkarte.leisteZu',
  filterZu: 'weltkarte.filterZu',
  karte: 'weltkarte.karte',
  ebenenZu: 'weltkarte.ebenenZu',
  // Layer ids are unique across maps, so one list serves every map.
  ebenenAus: 'weltkarte.ebenenAus',
  kuerzelZu: 'weltkarte.kuerzelZu',
};
const nurTouch = () => window.matchMedia('(pointer: coarse)').matches;
const schmal = () => window.matchMedia('(max-width: 47.5rem)').matches;
function lies(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function liesIds(k: string): Set<number> {
  try {
    const v: unknown = JSON.parse(lies(k) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []);
  } catch {
    return new Set();
  }
}
function schreib(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    // private mode: the setting just isn't remembered
  }
}

type Werkzeug = null | 'ort' | 'verschieben' | 'route' | 'massstab' | 'zusammenfuehren' | 'zeichnen' | 'bearbeiten';
/** Snapping and picking reach this far around the cursor, in screen pixels. */
const EINRASTEN_PX = 10;
const TREFFER_PX = 6;

export default function Weltkarte() {
  const { user } = useAuth();
  const istGm = user.isGm;
  // /karte = the world map, /karte/:id = any map (phase 2: maps of places).
  const { id: idParam } = useParams();
  const navigate = useNavigate();
  // Coming up from a sub-map: the place it hangs on gets selected and centred.
  const location = useLocation();
  const zielOrt = (location.state as { ort?: unknown } | null)?.ort;
  const zielErledigt = useRef<string | null>(null);
  const karteIdAusUrl = idParam && /^\d+$/.test(idParam) ? Number(idParam) : null;

  const [gruppen, setGruppen] = useState<KartenGruppe[] | null>(null);
  const [karten, setKarten] = useState<KarteInfo[] | null>(null);
  const [ladeFehler, setLadeFehler] = useState('');
  const [ansicht, setAnsicht] = useState<Ansicht | undefined>(undefined);
  // GM lens: the group "im Blick" (null = none). Never sent to the server.
  const [blick, setBlick] = useState<number | null>(null);
  // The places together with the key they answer, so a stale response for
  // another group/map can never be shown (CLAUDE.md: async state carries its identity).
  const [geladen, setGeladen] = useState<{ schluessel: string; orte: KartenOrt[] } | null>(null);
  // Drawn layers (phase 4), keyed the same way as the places.
  const [ebenenGeladen, setEbenenGeladen] = useState<{ schluessel: string; ebenen: KartenEbene[] } | null>(null);
  const [ebenenAus, setEbenenAus] = useState<Set<number>>(() => liesIds(SPEICHER.ebenenAus));
  const [ebenenZu, setEbenenZu] = useState(() => lies(SPEICHER.ebenenZu) === '1');
  // Drawing (GM, phase 4): the mode (layer + kind), the corners so far, and
  // what the hint bar says when a shape can't be finished yet.
  const [zeichenModus, setZeichenModus] = useState<Zeichenmodus | null>(null);
  const [entwurfPunkte, setEntwurfPunkte] = useState<Punkt[]>([]);
  const [zeichenWarnung, setZeichenWarnung] = useState('');
  const [formDialog, setFormDialog] = useState(false);
  const [neueEbene, setNeueEbene] = useState(false);
  const [kuerzelZu, setKuerzelZu] = useState(() => lies(SPEICHER.kuerzelZu) === '1');
  // Edit mode: the selected shape (kept by id across reloads).
  const [gewaehlteForm, setGewaehlteForm] = useState<number | null>(null);
  // One shape opened by right-click outside edit mode: its panel only, the
  // layer stays locked.
  const [einzelForm, setEinzelForm] = useState<{ ebeneId: number; formId: number } | null>(null);
  const [formMenue, setFormMenue] = useState<{ x: number; y: number; eintraege: FormMenueEintrag[] } | null>(null);
  const [hervor, setHervor] = useState<Hervorhebung | null>(null);

  const [fTypen, setFTypen] = useState<Set<string>>(new Set());
  const [fHerkunft, setFHerkunft] = useState<Set<string>>(new Set());
  const [fKategorien, setFKategorien] = useState<Set<string>>(new Set());
  const [dKategorien, setDKategorien] = useState<Set<string>>(new Set());
  const [suche, setSuche] = useState('');
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [werkzeug, setWerkzeugRoh] = useState<Werkzeug>(null);
  // The route together with the map its points belong to (see `route` below).
  const [routeStand, setRouteStand] = useState<{ karteId: number; route: Route } | null>(null);
  const [messpunkte, setMesspunkte] = useState<Punkt[]>([]);
  const [zoom, setZoom] = useState(0);
  const [neuerOrt, setNeuerOrt] = useState<Punkt | null>(null);
  // Merge: the GM place picked as target for the selected group place (confirm pending).
  const [zusammenZiel, setZusammenZiel] = useState<number | null>(null);
  const [bildDialog, setBildDialog] = useState<null | 'neu' | 'ersetzen'>(null);
  const [umbenennen, setUmbenennen] = useState(false);
  const [planBildLaeuft, setPlanBildLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const [leisteZu, setLeisteZu] = useState(() => schmal() || lies(SPEICHER.leisteZu) === '1');
  const [filterZu, setFilterZu] = useState(() => lies(SPEICHER.filterZu) === '1');
  const [ohneAnimation, setOhneAnimation] = useState(true);
  const karteRef = useRef<KarteHandle>(null);
  // Every tool change starts a fresh measurement; the route panel takes the
  // detail panel's slot, so opening it drops the selection.
  const setWerkzeug = (w: Werkzeug) => {
    setWerkzeugRoh(w);
    setMesspunkte([]);
    setEntwurfPunkte([]);
    setZeichenWarnung('');
    setGewaehlteForm(null);
    setEinzelForm(null);
    setFormMenue(null);
    if (w !== 'zeichnen' && w !== 'bearbeiten') setZeichenModus(null);
    if (w === 'route') setGewaehlt(null);
  };
  const leisteRef = useRef<HTMLElement>(null);

  useEffect(() => {
    // No slide while the remembered fold state is applied on load.
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setOhneAnimation(false)));
    return () => cancelAnimationFrame(id);
  }, []);

  // Groups once; they decide the view.
  useEffect(() => {
    let aktuell = true;
    ladeGruppen()
      .then((g) => {
        if (!aktuell) return;
        setGruppen(g);
        const gemerkt = lies(SPEICHER.ansicht);
        const gemerktId = gemerkt && /^\d+$/.test(gemerkt) ? Number(gemerkt) : null;
        if (istGm) {
          // The GM always loads everything; a remembered group becomes the lens.
          setAnsicht(null);
          setBlick(gemerktId !== null && g.some((x) => x.id === gemerktId) ? gemerktId : null);
        }
        else if (g.length === 0) setKarten([]); // no group, no map knowledge: nothing to fetch
        else setAnsicht(g.find((x) => x.id === gemerktId)?.id ?? g[0].id);
      })
      .catch((e) => aktuell && setLadeFehler(e instanceof Error ? e.message : 'Laden fehlgeschlagen.'));
    return () => {
      aktuell = false;
    };
  }, [istGm]);

  // Maps per view: which sub-maps exist for a viewer depends on the places
  // its group can see. The previous list stays on screen while switching.
  useEffect(() => {
    if (ansicht === undefined) return;
    let aktuell = true;
    ladeKarten(ansicht)
      .then((k) => aktuell && setKarten(k))
      .catch((e) => aktuell && setLadeFehler(e instanceof Error ? e.message : 'Laden fehlgeschlagen.'));
    return () => {
      aktuell = false;
    };
  }, [ansicht]);

  // Top-level maps (continents, planes …) in the GM's order; /karte opens the
  // one this browser showed last, else the first.
  const hauptkarten = karten?.filter((k) => k.ortId === null) ?? [];
  const gemerkteKarte = Number(lies(SPEICHER.karte));
  const weltkarte = hauptkarten.find((k) => k.id === gemerkteKarte) ?? hauptkarten[0] ?? null;
  // A map named in the URL that this view can't see stays null: the server
  // never listed it, so there is nothing to show (and nothing was sent).
  const karte = idParam === undefined ? weltkarte : (karten?.find((k) => k.id === karteIdAusUrl) ?? null);
  const schluessel = karte && ansicht !== undefined ? `${karte.id}:${ansicht}` : null;
  const orteKanon = geladen && geladen.schluessel === schluessel ? geladen.orte : null;
  // Timelines (phase 4, 2b): under the lens the map, the list and the filters
  // show the group's world, a GM place with that group's type and position.
  // The place panel gets the canon place (orteKanon) and works out the rest.
  const orte = useMemo(
    () =>
      blick === null || !orteKanon
        ? orteKanon
        : orteKanon.map((o) => {
            const z = ortInZeitlinieFuer(o, blick);
            return z && (z.x !== o.x || z.y !== o.y || z.typ !== o.typ) ? { ...o, x: z.x, y: z.y, typ: z.typ } : o;
          }),
    [orteKanon, blick],
  );
  // GM: places whose world differs, under the lens for that group, in the
  // canon view for any group (type, position or entries „gilt nicht für").
  const abweichendeOrte = useMemo(() => {
    const s = new Set<number>();
    for (const o of orteKanon ?? []) {
      if (!o.gm || o.gruppeId !== null) continue;
      const ungueltig = o.eintraege.some((e) =>
        blick === null ? !!e.gm?.ungueltigFuer.length : !!e.gm?.ungueltigFuer.includes(blick),
      );
      const anders =
        blick === null
          ? o.gm.abweichungen.some((a) => a.typ !== null || a.x !== null)
          : !!ortInZeitlinieFuer(o, blick)?.abweichend;
      if (ungueltig || anders) s.add(o.id);
    }
    return s;
  }, [orteKanon, blick]);
  const ebenenAlle = ebenenGeladen && ebenenGeladen.schluessel === schluessel ? ebenenGeladen.ebenen : null;
  // Under the GM's lens only the layers that concern the group: everything
  // below (map, sidebar, drawing, right-click) works on these.
  const ebenen = useMemo(() => ebenenAlle && ebenenImBlick(ebenenAlle, blick), [ebenenAlle, blick]);
  const gmGesamt = istGm && ansicht === null;

  // Lens: which places the group in view doesn't know, and the names it knows
  // the others by. A map the group can't see at all leaves everything unknown.
  const karteBekannt = blick === null || !karte || (karte.sichtbarFuer ?? []).includes(blick);
  const blickDaten = useMemo(() => {
    if (blick === null || !orte) return null;
    const unbekannt = new Set<number>();
    const namen = new Map<number, string>();
    for (const o of orte) {
      if (!karteBekannt || !ortBekannt(o, blick)) unbekannt.add(o.id);
      else {
        const n = ortNameFuer(o, blick);
        if (n !== o.name) namen.set(o.id, n);
      }
    }
    return { unbekannt, namen };
  }, [orte, blick, karteBekannt]);

  // Live refetch: the answer is applied only if it still describes what is
  // on screen (the viewer may have switched groups meanwhile).
  const schluesselRef = useRef(schluessel);
  schluesselRef.current = schluessel;
  const ansichtRef = useRef(ansicht);
  ansichtRef.current = ansicht;
  const karteId = karte?.id ?? null;
  // The last route of each map is kept in this browser. Read during render and
  // saved only by the reader's own change, so one map's route can never end up
  // under another map's id.
  const gespeicherteRoute = useMemo(() => ladeRoute(user.id, karteId), [user.id, karteId]);
  const route = routeStand && routeStand.karteId === karteId ? routeStand.route : gespeicherteRoute;
  const { etappen, rastAlle } = route;
  const routeAendern = (teil: Partial<Route>) => {
    if (karteId === null) return;
    const neu = { ...route, ...teil };
    setRouteStand({ karteId, route: neu });
    merkeRoute(user.id, karteId, neu);
  };
  const setEtappen = (e: EtappenPlan[]) => routeAendern({ etappen: e });
  const nachladen = useCallback(() => {
    if (karteId === null || ansicht === undefined) return;
    const key = `${karteId}:${ansicht}`;
    ladeOrte(karteId, ansicht)
      .then((o) => key === schluesselRef.current && setGeladen({ schluessel: key, orte: o }))
      .catch((e) => key === schluesselRef.current && setFehler(e instanceof Error ? e.message : 'Laden fehlgeschlagen.'));
    ladeEbenen(karteId, ansicht)
      .then((e) => key === schluesselRef.current && setEbenenGeladen({ schluessel: key, ebenen: e }))
      .catch((e) => key === schluesselRef.current && setFehler(e instanceof Error ? e.message : 'Laden fehlgeschlagen.'));
  }, [karteId, ansicht]);

  useEffect(() => {
    if (karteId === null || ansicht === undefined) return;
    let aktuell = true;
    const key = `${karteId}:${ansicht}`;
    ladeOrte(karteId, ansicht)
      .then((o) => aktuell && setGeladen({ schluessel: key, orte: o }))
      .catch((e) => aktuell && setFehler(e instanceof Error ? e.message : 'Laden fehlgeschlagen.'));
    ladeEbenen(karteId, ansicht)
      .then((e) => aktuell && setEbenenGeladen({ schluessel: key, ebenen: e }))
      .catch((e) => aktuell && setFehler(e instanceof Error ? e.message : 'Laden fehlgeschlagen.'));
    return () => {
      aktuell = false;
    };
  }, [karteId, ansicht]);

  // Map changes (image, scale) come over the same content-free ping as place
  // changes, so a ping refreshes both.
  const kartenNeu = useCallback(async () => {
    if (ansicht === undefined) return;
    const k = await ladeKarten(ansicht);
    if (ansichtRef.current === ansicht) setKarten(k);
  }, [ansicht]);
  const live = useCallback(() => {
    nachladen();
    kartenNeu().catch(() => undefined);
  }, [nachladen, kartenNeu]);
  useLive(karteId, ansicht, live);

  // Another map: selection, tools and drawn lines belong to the old one.
  // The map list is refetched too: live pings only reach the map on screen,
  // so changes to maps elsewhere (a group adding one) arrive here.
  useEffect(() => {
    setGewaehlt(null);
    setHervor(null);
    setWerkzeugRoh(null);
    setZeichenModus(null);
    setEntwurfPunkte([]);
    setZeichenWarnung('');
    setFormDialog(false);
    setGewaehlteForm(null);
    setEinzelForm(null);
    setFormMenue(null);
    setRouteStand(null); // the other map brings its own last route
    setMesspunkte([]);
    setFehler('');
    if (karteId !== null) kartenNeu().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a map change
  }, [karteId]);

  // Remember the top-level map the shown map belongs to (for /karte).
  useEffect(() => {
    if (!karte || !karten) return;
    let k: KarteInfo | undefined = karte;
    for (let i = 0; k && k.elternId !== null && i < 32; i++) k = karten.find((x) => x.id === k!.elternId);
    if (k && k.ortId === null) schreib(SPEICHER.karte, String(k.id));
  }, [karte, karten]);

  const ansichtWaehlen = (wert: string) => {
    if (istGm) {
      // Only the lens changes: nothing is refetched, selection and tools stay.
      const g = wert === 'alle' ? null : Number(wert);
      setBlick(g);
      schreib(SPEICHER.ansicht, g === null ? 'alle' : String(g));
      return;
    }
    const a: Ansicht = wert === 'alle' ? null : Number(wert);
    setAnsicht(a);
    schreib(SPEICHER.ansicht, a === null ? 'alle' : String(a));
    setFHerkunft(new Set()); // the classes differ per view
    setGewaehlt(null);
    setWerkzeug(null);
  };

  const leisteSetzen = (zu: boolean, merken = true) => {
    setLeisteZu(zu);
    if (merken && !schmal()) schreib(SPEICHER.leisteZu, zu ? '1' : '0');
  };

  // ── drawn layers ───────────────────────────────────────────────────────
  // The GM's lens picks the timeline shown (canon without, the group's world
  // with it); a player already got only their own.
  const ebenenListe = useMemo(() => ebenenUebersicht(ebenen ?? [], gmGesamt, blick), [ebenen, gmGesamt, blick]);
  const formen = useMemo(
    () =>
      anzeigeFormen(ebenen ?? [], gmGesamt, blick, ebenenAus, hervor).map((f) =>
        f.id === einzelForm?.formId ? { ...f, betont: true, blass: false } : f,
      ),
    [ebenen, gmGesamt, blick, ebenenAus, hervor, einzelForm],
  );
  const ebeneSchalten = (ebeneId: number, aus: boolean) => {
    const neu = new Set(ebenenAus);
    if (aus) {
      neu.add(ebeneId);
      if (einzelForm?.ebeneId === ebeneId) setEinzelForm(null); // no panel for a shape that isn't shown
    } else neu.delete(ebeneId);
    setEbenenAus(neu);
    schreib(SPEICHER.ebenenAus, JSON.stringify([...neu]));
  };

  /**
   * Puts the GM's answer for one layer into the loaded list, if that list
   * still belongs to the map and view the request was made for.
   */
  const ebeneErsetzen = (neu: KartenEbene, fuer: string | null = schluessel) =>
    setEbenenGeladen((alt) => {
      if (!alt || alt.schluessel !== fuer) return alt;
      const da = alt.ebenen.some((e) => e.id === neu.id);
      return { ...alt, ebenen: da ? alt.ebenen.map((e) => (e.id === neu.id ? neu : e)) : [...alt.ebenen, neu] };
    });
  const zeichnenSetzen = (m: Zeichenmodus | null) => {
    if (!m) return setWerkzeug(null);
    setWerkzeug(m.art === 'bearbeiten' ? 'bearbeiten' : 'zeichnen');
    setZeichenModus(m);
    if (m.art === 'bearbeiten') setGewaehlt(null); // the shape panel takes the place panel's slot
    if (ebenenAus.has(m.ebeneId)) ebeneSchalten(m.ebeneId, false); // work where it shows
  };
  const zeichenEbene = ebenen?.find((e) => e.id === zeichenModus?.ebeneId) ?? null;
  // The layer being drawn on is gone from view (lens switched, no longer for
  // this group, deleted elsewhere): leave its mode.
  const modusEbeneWeg = !!ebenen && !!zeichenModus && !zeichenEbene;
  const einzelEbeneWeg = !!ebenen && !!einzelForm && !ebenen.some((e) => e.id === einzelForm.ebeneId);
  useEffect(() => {
    if (modusEbeneWeg) {
      setWerkzeug(null);
      setFormDialog(false);
    }
    if (einzelEbeneWeg) setEinzelForm(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setWerkzeug only sets state
  }, [modusEbeneWeg, einzelEbeneWeg]);
  /** Lens: whether a layer concerns the group in view. */
  const ebeneGiltSetzen = async (ebeneId: number, gilt: boolean) => {
    if (blick === null) return;
    const fuer = schluessel;
    try {
      ebeneErsetzen(await setzeEbeneGilt(ebeneId, blick, gilt), fuer);
      if (gilt && ebenenAus.has(ebeneId)) ebeneSchalten(ebeneId, false); // added = meant to be seen
      if (!gilt && hervor?.ebeneId === ebeneId) setHervor(null);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    }
  };
  const zeichenArt = zeichenModus && zeichenModus.art !== 'bearbeiten' ? zeichenModus.art : null;
  const entwurf = useMemo<Entwurf | null>(
    () => (werkzeug === 'zeichnen' && zeichenArt ? { art: zeichenArt, punkte: entwurfPunkte } : null),
    [werkzeug, zeichenArt, entwurfPunkte],
  );
  // The mode's layer in the timeline shown: what snapping, linking and
  // picking work on. Under the lens that is the group's geometry, also for
  // shapes the group doesn't know (they exist in its world).
  const geoFormen = useMemo<GeoForm[]>(
    () =>
      gmGesamt && zeichenEbene
        ? formenDerZeitlinie(zeichenEbene, blick)
            .filter((z) => z.form.bearbeitbar)
            .map((z) => ({ id: z.form.id, art: z.form.art, punkte: z.punkte }))
        : [],
    [gmGesamt, zeichenEbene, blick],
  );
  // The selected shape in the timeline shown, for its panel: picked in edit
  // mode, or opened on its own by right-click.
  const panelEbene = werkzeug === 'bearbeiten' ? zeichenEbene : (ebenen?.find((e) => e.id === einzelForm?.ebeneId) ?? null);
  const panelFormId = werkzeug === 'bearbeiten' ? gewaehlteForm : (einzelForm?.formId ?? null);
  const gewaehlteZf = useMemo(
    () =>
      gmGesamt && panelEbene && panelFormId !== null
        ? (formenDerZeitlinie(panelEbene, blick).find((z) => z.form.id === panelFormId) ?? null)
        : null,
    [gmGesamt, panelEbene, panelFormId, blick],
  );
  /** Right-click without a tool: every visible shape at that spot, lines first, then the smallest area. */
  const formMenueOeffnen = (p: Punkt, bei: { x: number; y: number }) => {
    const eintraege = trefferTest(p, formen, TREFFER_PX / 2 ** zoom).flatMap((id): FormMenueEintrag[] => {
      const ebene = ebenen?.find((e) => e.id === formen.find((f) => f.id === id)?.ebeneId);
      const z = ebene && formenDerZeitlinie(ebene, blick).find((x) => x.form.id === id);
      if (!ebene || !z?.form.bearbeitbar) return [];
      const l = ebene.legende.find((x) => x.id === z.legendeId);
      const name = z.name ?? l?.name ?? (z.form.art === 'flaeche' ? 'Fläche ohne Namen' : 'Linie ohne Namen');
      return [{ ebeneId: ebene.id, formId: id, name, ebeneName: ebene.name, farbe: l?.farbe ?? null }];
    });
    setFormMenue(eintraege.length ? { ...bei, eintraege } : null);
  };
  const bearbeitung = useMemo<EditorDaten | null>(
    () =>
      werkzeug === 'bearbeiten' && karte
        ? { formen: geoFormen, gewaehlt: gewaehlteForm, breite: karte.breite, hoehe: karte.hoehe }
        : null,
    [werkzeug, geoFormen, gewaehlteForm, karte],
  );
  /** Saves edited shapes as one batch; under the lens they become the group's deviations. */
  const formenAendern = async (a: FormAenderung[]) => {
    if (!zeichenEbene || !a.length) return;
    const fuer = schluessel;
    try {
      ebeneErsetzen(await aendereFormen(zeichenEbene.id, blick, a), fuer);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
      nachladen(); // back to what the server has
    }
  };
  // A click adds a corner, kept inside the image (the server refuses others)
  // and snapped onto a corner or edge of the layer unless Shift is held.
  // A second click on (nearly) the same spot is the first half of a
  // double-click, not a corner.
  const eckeSetzen = (p: Punkt, ohneEinrasten: boolean) => {
    if (!karte) return;
    const roh = { x: Math.min(Math.max(p.x, 0), karte.breite), y: Math.min(Math.max(p.y, 0), karte.hoehe) };
    const q = (!ohneEinrasten && rasteEin(roh, geoFormen, EINRASTEN_PX / 2 ** zoom)?.punkt) || roh;
    const toleranz = 5 / 2 ** zoom;
    setZeichenWarnung('');
    setEntwurfPunkte((alt) => {
      const z = alt[alt.length - 1];
      return z && Math.hypot(z.x - q.x, z.y - q.y) <= toleranz ? alt : [...alt, q];
    });
  };
  const zeichnenFertig = () => {
    if (!entwurf) return;
    const { art, punkte } = entwurf;
    if (punkte.length < MIN_PUNKTE[art]) {
      setZeichenWarnung(art === 'flaeche' ? 'Eine Fläche braucht mindestens drei Punkte.' : 'Eine Linie braucht mindestens zwei Punkte.');
      return;
    }
    if (art === 'flaeche' && flaecheKreuztSich(punkte)) {
      setZeichenWarnung('Die Fläche kreuzt sich selbst. Rücktaste entfernt den letzten Punkt.');
      return;
    }
    setFormDialog(true);
  };
  const formSpeichern = async (d: FormDaten) => {
    if (!entwurf || !zeichenEbene) return;
    const fuer = schluessel;
    let legendeId = typeof d.legende === 'number' ? d.legende : null;
    let neueLegende: number | null = null;
    if (d.legende !== null && typeof d.legende === 'object') {
      const r = await legeLegendeAnMitId(zeichenEbene, d.legende);
      ebeneErsetzen(r.ebene, fuer);
      neueLegende = r.id;
      legendeId = neueLegende;
    }
    try {
      // Corners snapped onto a neighbour's edge get inserted there too.
      const nachbarn = [...kantenVerknuepfen(geoFormen, entwurf.punkte, new Set())].map(([id, punkte]) => ({ id, punkte }));
      const r = await legeFormAn(zeichenEbene.id, {
        art: entwurf.art,
        punkte: entwurf.punkte,
        nachbarn,
        name: d.name,
        legendeId,
        fuerAlleStufe: d.fuerAlleStufe,
        zeitlinie: blick,
      });
      ebeneErsetzen(r.ebene, fuer);
    } catch (e) {
      // Don't leave an unused legend entry behind for a shape that wasn't saved.
      if (neueLegende !== null) await loescheLegende(neueLegende).then((x) => ebeneErsetzen(x, fuer)).catch(() => undefined);
      throw e;
    }
    setFormDialog(false);
    setEntwurfPunkte([]); // the mode stays: the next neighbouring region follows
  };

  // ── filtering ──────────────────────────────────────────────────────────
  const q = suche.trim().toLocaleLowerCase('de');
  const passt = useCallback(
    (o: KartenOrt) => {
      if (fTypen.size && !fTypen.has(o.typ)) return false;
      if (fHerkunft.size && !fHerkunft.has(herkunftKey(o))) return false;
      if (fKategorien.size && !o.eintraege.some((e) => fKategorien.has(e.kategorie))) return false;
      if (!q) return true;
      if (`${o.name} ${blickDaten?.namen.get(o.id) ?? ''}`.toLocaleLowerCase('de').includes(q)) return true;
      return o.eintraege.some((e) => `${e.titel} ${e.text}`.toLocaleLowerCase('de').includes(q));
    },
    [fTypen, fHerkunft, fKategorien, q, blickDaten],
  );
  // With a lens: what the group knows first, each part by the name shown.
  const gezeigt = useMemo(() => {
    const unbekannt = (o: KartenOrt) => (blickDaten?.unbekannt.has(o.id) ? 1 : 0);
    const name = (o: KartenOrt) => blickDaten?.namen.get(o.id) ?? o.name;
    return (orte ?? []).filter(passt).sort((a, b) => unbekannt(a) - unbekannt(b) || name(a).localeCompare(name(b), 'de'));
  }, [orte, passt, blickDaten]);
  const gewaehlterOrt = orte?.find((o) => o.id === gewaehlt) ?? null;
  const gewaehlterOrtKanon = orteKanon?.find((o) => o.id === gewaehlt) ?? null;
  const aktiveFilter = fTypen.size + fHerkunft.size + fKategorien.size;

  const waehle = (id: number | null, fliegen = false) => {
    if (id !== gewaehlt) setDKategorien(new Set(fKategorien)); // the sidebar's entry filter carries over
    setGewaehlt(id);
    setEinzelForm(null); // both panels share one slot
    const o = orte?.find((x) => x.id === id);
    if (fliegen && o) fliegeZu(o);
  };
  // Once per navigation, as soon as this map's places are there.
  useEffect(() => {
    if (typeof zielOrt !== 'number' || !orte || zielErledigt.current === location.key) return;
    zielErledigt.current = location.key;
    if (orte.some((o) => o.id === zielOrt)) waehle(zielOrt, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the places arrive, not on every selection
  }, [orte, zielOrt, location.key]);
  const fliegeZu = (o: Punkt) => {
    const links = !leisteZu && !schmal() ? (leisteRef.current?.offsetWidth ?? 0) : 0;
    const rechts = Math.min(368, window.innerWidth * 0.6);
    karteRef.current?.fliegeZu(o, links, rechts);
  };

  const wegpunkt = (p: Wegpunkt) => {
    const liste = etappen.length ? etappen : [neueEtappe(null)];
    const letzte = liste[liste.length - 1];
    setEtappen([...liste.slice(0, -1), { ...letzte, punkte: [...letzte.punkte, wegpunktAus(p)] }]);
  };
  const messpunkt = (p: Punkt) => {
    if (messpunkte.length === 0) setMesspunkte([{ x: p.x, y: p.y }]);
    else if (messpunkte.length === 1) setMesspunkte([messpunkte[0], { x: p.x, y: p.y }]);
  };
  const messPx = messpunkte.length === 2 ? streckeInPx(messpunkte) : null;

  const nachSchreiben = (ort: KartenOrt | null, geloeschtId?: number) => {
    setFehler('');
    setGeladen((alt) => {
      if (!alt) return alt;
      let liste = alt.orte;
      if (geloeschtId !== undefined) liste = liste.filter((o) => o.id !== geloeschtId);
      if (ort) liste = liste.some((o) => o.id === ort.id) ? liste.map((o) => (o.id === ort.id ? ort : o)) : [...liste, ort];
      return { ...alt, orte: liste };
    });
    if (geloeschtId !== undefined && gewaehlt === geloeschtId) setGewaehlt(null);
  };

  const kartenKlick = async (p: Punkt, mod: { shift: boolean } = { shift: false }) => {
    if (werkzeug === 'ort') {
      setNeuerOrt(p);
    } else if (werkzeug === 'verschieben' && gewaehlterOrt) {
      setWerkzeug(null);
      try {
        // Under the lens a GM place moves in that group's timeline only.
        nachSchreiben(
          gmGesamt && blick !== null && gewaehlterOrt.gruppeId === null
            ? await aendereOrtInZeitlinie(gewaehlterOrt.id, blick, { x: p.x, y: p.y })
            : await aendereOrt(gewaehlterOrt.id, ansicht ?? null, { x: p.x, y: p.y }),
        );
      } catch (e) {
        setFehler(e instanceof Error ? e.message : 'Verschieben fehlgeschlagen.');
      }
    } else if (werkzeug === 'route') {
      wegpunkt(p);
    } else if (werkzeug === 'massstab') {
      messpunkt(p);
    } else if (werkzeug === 'zeichnen') {
      eckeSetzen(p, mod.shift);
    } else if (werkzeug === 'bearbeiten') {
      // Lines first, then the smallest area; a repeated click reaches the one below.
      setGewaehlteForm(naechsterTreffer(trefferTest(p, geoFormen, TREFFER_PX / 2 ** zoom), gewaehlteForm));
    } else if (!werkzeug) {
      setGewaehlt(null); // a click on empty map clears the selection
      setEinzelForm(null);
    }
  };

  // Merge targets: GM places only (a group place first has to be converted).
  const istZiel = (o: KartenOrt) => o.herkunft !== 'gruppe' && o.id !== gewaehlt;

  // A place clicked while measuring snaps the point onto it.
  const ortKlick = (id: number) => {
    const o = orte?.find((x) => x.id === id);
    if (werkzeug === 'zusammenfuehren') {
      if (o && istZiel(o)) setZusammenZiel(o.id);
      else setFehler('Als Ziel kommen nur Orte der Spielleitung infrage.');
      return;
    }
    if (!werkzeug) waehle(id);
    else if (werkzeug === 'route' && o) wegpunkt({ x: o.x, y: o.y, ortId: o.id });
    else if (werkzeug === 'massstab' && o) messpunkt(o);
  };

  const linien = useMemo<Linie[]>(() => {
    if (werkzeug === 'massstab') return [{ punkte: messpunkte, klasse: 'wk-messlinie' }];
    if (werkzeug !== 'route') return [];
    return etappen.map((e, i) => ({
      punkte: e.punkte,
      klasse: `wk-etappe-${i % ETAPPEN_FARBEN}`,
      gestrichelt: e.modus === 'schiff' || e.modus === 'flussboot',
    }));
  }, [werkzeug, etappen, messpunkte]);

  // Escape leaves a tool. While drawing it first drops the unfinished shape;
  // Backspace removes the last corner, Enter finishes. An open dialog keeps
  // its keys, and so does a text field. (No dependency list: the handler
  // needs the current corners, and re-subscribing is cheap.)
  useEffect(() => {
    if (!werkzeug && !einzelForm) return;
    const h = (e: KeyboardEvent) => {
      // By the page, not by e.target: after a click on plain text or beside the
      // dialog the focus is on <body>.
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (!werkzeug) {
        if (e.key === 'Escape') setEinzelForm(null);
        return;
      }
      if (werkzeug === 'bearbeiten') {
        // Corner keys belong to the editor; Esc drops the selection, then the mode.
        if (e.key !== 'Escape') return;
        if (gewaehlteForm !== null) setGewaehlteForm(null);
        else setWerkzeug(null);
        return;
      }
      if (werkzeug !== 'zeichnen') {
        if (e.key === 'Escape') setWerkzeug(null);
        return;
      }
      // FormDialog opens on the closing click; its keys are not the drawing's.
      if (formDialog || neueEbene) return;
      if (e.key === 'Escape') {
        if (entwurfPunkte.length) {
          setEntwurfPunkte([]);
          setZeichenWarnung('');
        } else setWerkzeug(null);
        return;
      }
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'Backspace') {
        e.preventDefault();
        setEntwurfPunkte((alt) => alt.slice(0, -1));
        setZeichenWarnung('');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        zeichnenFertig();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  // ── rendering ──────────────────────────────────────────────────────────
  const gruppenName = (id: number) => gruppen?.find((g) => g.id === id)?.name ?? '';

  if (ladeFehler) return <div className="wk-seite"><p className="wk-hinweisseite">{ladeFehler}</p></div>;
  if (!gruppen || !karten) return <div className="wk-seite"><p className="wk-hinweisseite muted">Lade Karte …</p></div>;

  if (!istGm && gruppen.length === 0) {
    return (
      <div className="wk-seite">
        <div className="wk-hinweisseite">
          <h1>Weltkarte</h1>
          <p>Die Weltkarte zeigt das Wissen einer festen Gruppe. Sie steht zur Verfügung, sobald ein Charakter einer Gruppe angehört.</p>
        </div>
      </div>
    );
  }
  if (!karte && idParam !== undefined) {
    return (
      <div className="wk-seite">
        <div className="wk-hinweisseite">
          <h1>Karte nicht gefunden</h1>
          <p>Diese Karte gibt es nicht, oder sie ist in dieser Ansicht nicht sichtbar.</p>
          {!istGm && gruppen.length > 0 && (
            <label className="wk-ansicht">
              <span className="wk-etikett">Ansicht als Gruppe</span>
              <select value={String(ansicht ?? '')} onChange={(e) => ansichtWaehlen(e.target.value)}>
                {gruppen.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p>
            <Link to="/karte">Zur Weltkarte</Link>
          </p>
        </div>
      </div>
    );
  }
  if (!karte) {
    return (
      <div className="wk-seite">
        <div className="wk-hinweisseite">
          <h1>Weltkarte</h1>
          {istGm ? (
            <>
              <p>Es gibt noch keine Karte. Das Kartenbild wird beim Anlegen hochgeladen und in Kacheln zerlegt.</p>
              <button type="button" className="primary" onClick={() => setBildDialog('neu')}>Karte anlegen</button>
            </>
          ) : (
            <p>Die Spielleitung hat noch keine Karte angelegt.</p>
          )}
        </div>
        <KartenbildDialog
          offen={bildDialog === 'neu'}
          neueKarte
          onAbbrechen={() => setBildDialog(null)}
          onHochladen={async ({ name, datei }) => {
            const k = await legeKarteAn(name);
            await ladeKartenbildHoch(k.id, null, datei);
            await kartenNeu();
            setBildDialog(null);
          }}
        />
      </div>
    );
  }

  const klassen = herkunftKlassen(gmGesamt, gruppen, ansicht ?? null);
  const betrachter = { istGm, gruppeId: ansicht ?? null };
  const darfBearbeiten = darfKarteBearbeiten(karte, betrachter);
  const bildKarte = karte.art === 'bild';
  const unterkarte = karte.ortId !== null;
  // Breadcrumb: up the chain of parent maps, as far as this view's list goes.
  const pfad: typeof karten = [];
  for (let k: typeof karte | undefined = karte; k && pfad.length < 32; k = karten.find((x) => x.id === k!.elternId)) {
    pfad.unshift(k);
    if (k.elternId === null) break;
  }
  const kartenAmOrt = (ortId: number) => karten.filter((k) => k.ortId === ortId);
  const kartenLink = (k: KarteInfo) => `/karte/${k.id}`;
  // The map one level up, with the place this map hangs on.
  const obere = pfad.length > 1 ? pfad[pfad.length - 2] : null;
  // On a top-level map: switch to another one (the GM also manages them here).
  const zeigeWahl = !unterkarte && (hauptkarten.length > 1 || gmGesamt);
  const planKarte = karte.art === 'plan';
  const bildErneuern = async () => {
    setPlanBildLaeuft(true);
    setFehler('');
    try {
      await erneuerePlanbild(karte.id, ansicht ?? null);
      await kartenNeu();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Das Bild konnte nicht erneuert werden.');
    } finally {
      setPlanBildLaeuft(false);
    }
  };
  const alleOrte = orte ?? [];
  const sichtbareEintraege = alleOrte.flatMap((o) => o.eintraege);
  const hinweis =
    werkzeug === 'ort'
      ? gmGesamt
        ? blick !== null
          ? `Auf die Karte klicken: neuer Ort, sichtbar für die Spielleitung und ${gruppenName(blick)}.`
          : 'Auf die Karte klicken: neuer Ort, zunächst nur für die Spielleitung sichtbar.'
        : `Auf die Karte klicken: neuer Ort für ${gruppenName(ansicht ?? 0)}.`
      : werkzeug === 'verschieben'
        ? `Auf die Karte klicken: neue Position für ${gewaehlterOrt?.name ?? 'den Ort'}` +
          (gmGesamt && blick !== null && gewaehlterOrt?.gruppeId === null ? ` · nur Zeitlinie ${gruppenName(blick)}` : '.')
        : werkzeug === 'zusammenfuehren'
          ? `Ort der Spielleitung anklicken, mit dem „${gewaehlterOrt?.name ?? ''}“ zusammengeführt wird.`
        : werkzeug === 'route'
          ? 'Wegpunkte setzen. Ein Klick auf einen Ort rastet dort ein.'
          : werkzeug === 'massstab'
            ? messpunkte.length === 0
              ? 'Auf die Karte klicken: Anfang einer Strecke mit bekannter Länge.'
              : 'Auf die Karte klicken: Ende der Strecke.'
            : (werkzeug === 'zeichnen' || werkzeug === 'bearbeiten') && zeichenModus
              ? zeichenWarnung ||
                `${zeichenModus.art === 'flaeche' ? 'Fläche' : zeichenModus.art === 'linie' ? 'Linie' : 'Bearbeiten'} · ${zeichenEbene?.name ?? ''}` +
                  (blick !== null ? ` · nur Zeitlinie ${gruppenName(blick)}` : '')
              : '';

  // ── merge (GM, group place → GM place) ──────────────────────────────────
  const abstandText = (a: Punkt, b: Punkt) => {
    const px = streckeInPx([a, b]);
    return karte.kmProPx ? streckeText(px * karte.kmProPx) : null;
  };
  const naheZiele =
    werkzeug === 'zusammenfuehren' && gewaehlterOrt
      ? alleOrte
          .filter(istZiel)
          .map((o) => ({ ort: o, px: streckeInPx([gewaehlterOrt, o]) }))
          .sort((a, b) => a.px - b.px)
          .slice(0, 6)
          .map(({ ort }) => ({ ort, abstand: abstandText(gewaehlterOrt, ort) }))
      : [];
  const zusammenOrt = zusammenZiel === null ? null : (alleOrte.find((o) => o.id === zusammenZiel) ?? null);
  const zusammenZeilen = (() => {
    const q = gewaehlterOrt;
    if (!q || !zusammenOrt || q.gruppeId === null) return [];
    const gruppe = gruppenName(q.gruppeId);
    const zeilen = [`„${q.name}“ (${gruppe}) wird mit „${zusammenOrt.name}“ zusammengeführt.`];
    const r = zusammenOrt.gm?.aufgedeckt.find((a) => a.gruppeId === q.gruppeId);
    const bekanntAls = r ? r.label || zusammenOrt.name : q.name;
    zeilen.push(`${gruppe} kennt den Ort danach als „${bekanntAls}“.`);
    const n = q.eintraege.length;
    const k = kartenAmOrt(q.id);
    const teile = [n ? `${n} ${n === 1 ? 'Eintrag' : 'Einträge'}` : '', k.length ? `${k.length} ${k.length === 1 ? 'Karte' : 'Karten'}` : ''].filter(Boolean);
    if (teile.length) zeilen.push(`${teile.join(' und ')} ${n + k.length === 1 ? 'zieht' : 'ziehen'} mit um.`);
    const gmKarten = k.filter((x) => x.gruppeId === null).length;
    if (gmKarten) zeilen.push(`${gmKarten === 1 ? 'Eine Karte der Spielleitung wird' : `${gmKarten} Karten der Spielleitung werden`} wieder zum Entwurf.`);
    // A jump of more than 1 % of the map is worth a word.
    if (streckeInPx([q, zusammenOrt]) > Math.max(karte.breite, karte.hoehe) * 0.01) {
      const a = abstandText(q, zusammenOrt);
      zeilen.push(`Die Markierung springt dabei${a ? ` um etwa ${a}` : ''} an die Stelle von „${zusammenOrt.name}“.`);
    }
    zeilen.push('Der Gruppenort selbst wird gelöscht. Das lässt sich nicht rückgängig machen.');
    return zeilen;
  })();

  // Scale bar: a round length about 7.5rem wide at the current zoom, in m or km.
  const massstab = karte.kmProPx ? massstabStufe(karte.kmProPx / Math.pow(2, zoom), 7.5 * 16) : null;

  const chipZeile = (
    menge: Set<string>,
    setzen: (s: Set<string>) => void,
    optionen: { key: string; name: string; n: number; farbe?: string }[],
    beiKategorie = false,
  ) => {
    const sichtbar = optionen.filter((o) => o.n > 0 || menge.has(o.key));
    if (sichtbar.length === 0) return null;
    return (
    <div className="wk-chips">
      {sichtbar
        .map((o) => {
          const an = menge.has(o.key);
          return (
            <button
              key={o.key}
              type="button"
              className={`wk-chip${an ? ' wk-chip--an' : ''}`}
              aria-pressed={an}
              onClick={() => {
                const s = new Set(menge);
                if (an) s.delete(o.key);
                else s.add(o.key);
                setzen(s);
                if (beiKategorie) setDKategorien(new Set(s));
              }}
            >
              {o.farbe ? <span className="wk-farbpunkt" style={{ ['--c' as string]: o.farbe }} /> : <Glyphe k={o.key} />}
              {o.name}
              <span className="wk-anzahl">{o.n}</span>
            </button>
          );
        })}
    </div>
    );
  };

  // A block without any option to pick (no places of that kind yet) is left out.
  const filterBlock = (titel: string, menge: Set<string>, zuruecksetzen: () => void, inhalt: React.ReactNode) =>
    inhalt === null ? null : (
    <div className="wk-filterblock">
      <div className="wk-filterkopf">
        <span>{titel}</span>
        {menge.size > 0 && (
          <button type="button" className="wk-linkknopf" onClick={zuruecksetzen}>alle zeigen</button>
        )}
      </div>
      {inhalt}
    </div>
  );

  return (
    <div className="wk-seite">
      <div className={`wk-flaeche${leisteZu ? ' wk-leiste-zu' : ''}${ohneAnimation ? ' wk-ohne-animation' : ''}`}>
        <div className="wk-werkzeuge" role="toolbar" aria-label="Kartenwerkzeuge">
          {zeigeWahl && (
            <>
              <KartenWahl
                karten={hauptkarten}
                aktuell={karte.id}
                verwalten={gmGesamt}
                onWaehlen={(id) => navigate(`/karte/${id}`)}
                onNeu={() => setBildDialog('neu')}
                onOrdnen={async (ids) => {
                  await ordneHauptkarten(ids);
                  await kartenNeu();
                }}
                onLoeschen={async (id) => {
                  await loescheKarte(id, null);
                  await kartenNeu();
                  if (id === karte.id) navigate(`/karte/${hauptkarten.find((k) => k.id !== id)!.id}`);
                }}
                onFehler={setFehler}
              />
              <span className="wk-trenner" />
            </>
          )}
          {obere && (
            <>
              <button
                type="button"
                title={`Zurück zu „${obere.name}“, dort ist ${karte.ortName ? `„${karte.ortName}“` : 'der Ort'} ausgewählt`}
                onClick={() => navigate(kartenLink(obere), { state: { ort: karte.ortId } })}
              >
                ↑ {obere.name}
              </button>
              <span className="wk-trenner" />
            </>
          )}
          <button
            type="button"
            className={werkzeug === 'ort' ? 'wk-an' : ''}
            aria-pressed={werkzeug === 'ort'}
            title="Neuen Ort setzen"
            onClick={() => setWerkzeug(werkzeug === 'ort' ? null : 'ort')}
          >
            📍 Ort setzen
          </button>
          <button
            type="button"
            className={werkzeug === 'route' ? 'wk-an' : ''}
            aria-pressed={werkzeug === 'route'}
            title="Strecke zeichnen und Reisezeit berechnen"
            onClick={() => setWerkzeug(werkzeug === 'route' ? null : 'route')}
          >
            🧭 Reiseroute
          </button>
          {darfBearbeiten && (
            <>
              <span className="wk-trenner" />
              {bildKarte && (
                <>
                  <button
                    type="button"
                    className={werkzeug === 'massstab' ? 'wk-an' : ''}
                    aria-pressed={werkzeug === 'massstab'}
                    title="Maßstab festlegen"
                    onClick={() => setWerkzeug(werkzeug === 'massstab' ? null : 'massstab')}
                  >
                    📏 Maßstab
                  </button>
                  <button type="button" title="Kartenbild ersetzen" onClick={() => setBildDialog('ersetzen')}>
                    🖼 Kartenbild
                  </button>
                </>
              )}
              {planKarte && (
                <button
                  type="button"
                  title="Das Bild des Ortsplans neu zeichnen"
                  disabled={planBildLaeuft}
                  onClick={() => void bildErneuern()}
                >
                  {planBildLaeuft ? '⏳ Wird gezeichnet …' : '🖼 Bild erneuern'}
                </button>
              )}
              <button type="button" title="Karte umbenennen" onClick={() => setUmbenennen(true)}>
                ✏ Umbenennen
              </button>
            </>
          )}
        </div>
        {/* While drawing, the keys are in the shortcut legend on the map. */}
        {/* Lens = a group's timeline: said in the hint slot whenever no tool hint is up
            (the draw and edit hints name the timeline themselves). */}
        {!hinweis && blick !== null && (
          <div className="wk-hinweis wk-hinweis--zeitlinie" style={{ ['--wk-blick' as string]: gruppenFarbe(blick) }}>
            <span>Zeitlinie</span> {gruppenName(blick)}
          </div>
        )}
        {hinweis && <div className="wk-hinweis">{werkzeug === 'zeichnen' || werkzeug === 'bearbeiten' ? hinweis : `${hinweis} (Esc bricht ab)`}</div>}

        <aside ref={leisteRef} className="wk-leiste" aria-label="Orte und Filter">
          <div className="wk-leiste-kopf">
            {pfad.length > 1 && (
              <nav className="wk-pfad" aria-label="Kartenpfad">
                {pfad.slice(0, -1).map((k, i) => (
                  <span key={k.id}>
                    <Link to={kartenLink(k)} state={{ ort: pfad[i + 1].ortId }}>
                      {k.name}
                    </Link>
                    <span aria-hidden="true"> › </span>
                  </span>
                ))}
              </nav>
            )}
            <div className="wk-leiste-titel">
              <h1>{karte.name}</h1>
              <button
                type="button"
                className="small wk-einklappen"
                title="Seitenleiste einklappen"
                aria-label="Seitenleiste einklappen"
                onClick={() => leisteSetzen(true)}
              >
                «
              </button>
            </div>
            {unterkarte && karte.ortName && <div className="wk-unterzeile">Karte zu „{karte.ortName}“</div>}
            {(!istGm || gruppen.length > 0) && (
              <label className="wk-ansicht">
                <span className="wk-etikett">{istGm ? 'Gruppe im Blick' : 'Ansicht als Gruppe'}</span>
                <select
                  value={istGm ? (blick === null ? 'alle' : String(blick)) : String(ansicht ?? '')}
                  onChange={(e) => ansichtWaehlen(e.target.value)}
                >
                  {istGm && <option value="alle">keine</option>}
                  {gruppen.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {blick !== null && (
              <div className="wk-blick-hinweis">
                {karteBekannt
                  ? `Was ${gruppenName(blick)} nicht kennt, ist blass.`
                  : `${gruppenName(blick)} kennt diese Karte nicht.`}
              </div>
            )}
            {karte.entwurf && (
              <div className="wk-vorschau-hinweis">
                Entwurf: nur für die Spielleitung sichtbar.
                {darfEntwurfSetzen(karte, betrachter) && (
                  <button
                    type="button"
                    className="wk-linkknopf"
                    onClick={async () => {
                      try {
                        await aendereKarte(karte.id, null, { entwurf: false });
                        await kartenNeu();
                      } catch (e) {
                        setFehler(e instanceof Error ? e.message : 'Freigeben fehlgeschlagen.');
                      }
                    }}
                  >
                    Freigeben
                  </button>
                )}
              </div>
            )}
            <input
              type="search"
              value={suche}
              placeholder="Ort oder Eintrag suchen …"
              aria-label="Ort oder Eintrag suchen"
              onChange={(e) => setSuche(e.target.value)}
            />
          </div>

          <EbenenLeiste
            uebersicht={ebenenListe}
            aus={ebenenAus}
            setzeAus={ebeneSchalten}
            hervor={hervor}
            setzeHervor={setHervor}
            zu={ebenenZu}
            setzeZu={(zu) => {
              setEbenenZu(zu);
              schreib(SPEICHER.ebenenZu, zu ? '1' : '0');
            }}
            zeichnen={werkzeug === 'zeichnen' || werkzeug === 'bearbeiten' ? zeichenModus : null}
            onZeichnen={gmGesamt && karte.kachelVersion > 0 ? zeichnenSetzen : undefined}
            onNeueEbene={gmGesamt ? () => setNeueEbene(true) : undefined}
            onEbeneErsetzt={gmGesamt ? (e) => ebeneErsetzen(e) : undefined}
            onEbeneGeloescht={() => {
              setWerkzeug(null);
              setHervor(null);
              nachladen();
            }}
            onFehler={setFehler}
            gruppen={gruppen}
            blick={gmGesamt ? (gruppen.find((g) => g.id === blick) ?? null) : null}
            weitere={gmGesamt && ebenenAlle && ebenen ? ebenenAlle.filter((e) => !ebenen.includes(e)) : []}
            onGilt={gmGesamt ? ebeneGiltSetzen : undefined}
          />

          <section className={`wk-sektion${filterZu ? ' wk-sektion--zu' : ''}`}>
            <div className="wk-sektion-kopf">
              <button
                type="button"
                className="wk-sektion-schalter"
                aria-expanded={!filterZu}
                onClick={() => {
                  setFilterZu(!filterZu);
                  schreib(SPEICHER.filterZu, filterZu ? '0' : '1');
                }}
              >
                <span className="wk-pfeil">▾</span>Filter
                {aktiveFilter > 0 && <span className="wk-zaehler">{aktiveFilter}</span>}
              </button>
              {aktiveFilter > 0 && (
                <button
                  type="button"
                  className="wk-linkknopf"
                  onClick={() => {
                    setFTypen(new Set());
                    setFHerkunft(new Set());
                    setFKategorien(new Set());
                    setDKategorien(new Set());
                  }}
                >
                  zurücksetzen
                </button>
              )}
            </div>
            {!filterZu && (
              <div className="wk-sektion-inhalt">
                {filterBlock(
                  'Ortstyp',
                  fTypen,
                  () => setFTypen(new Set()),
                  chipZeile(
                    fTypen,
                    setFTypen,
                    ORT_TYPEN.map((t) => ({ key: t.key, name: t.name, n: alleOrte.filter((o) => o.typ === t.key).length })),
                  ),
                )}
                {filterBlock(
                  'Einträge über',
                  fKategorien,
                  () => {
                    setFKategorien(new Set());
                    setDKategorien(new Set());
                  },
                  chipZeile(
                    fKategorien,
                    setFKategorien,
                    EINTRAG_KATEGORIEN.map((k) => ({
                      key: k.key,
                      name: k.name,
                      n: sichtbareEintraege.filter((e) => e.kategorie === k.key).length,
                    })),
                    true,
                  ),
                )}
                {filterBlock(
                  'Herkunft',
                  fHerkunft,
                  () => setFHerkunft(new Set()),
                  chipZeile(
                    fHerkunft,
                    setFHerkunft,
                    klassen.map((k) => ({ ...k, n: alleOrte.filter((o) => herkunftKey(o) === k.key).length })),
                  ),
                )}
              </div>
            )}
          </section>

          <section className="wk-sektion wk-sektion--liste">
            <div className="wk-sektion-kopf">
              <div className="wk-sektion-schalter wk-sektion-etikett">
                Orte
                <span className="wk-anzahl">
                  {orte === null ? '' : gezeigt.length === alleOrte.length ? `(${alleOrte.length})` : `(${gezeigt.length} von ${alleOrte.length})`}
                </span>
              </div>
            </div>
            <div className="wk-liste">
              {orte === null && <p className="wk-leer">Lade …</p>}
              {orte !== null && gezeigt.length === 0 && (
                <p className="wk-leer">{alleOrte.length ? 'Keine Orte passen zum Filter.' : 'Noch keine Orte.'}</p>
              )}
              {gezeigt.map((o, i) => {
                const unbekannt = !!blickDaten?.unbekannt.has(o.id);
                const ersterUnbekannter = unbekannt && (i === 0 || !blickDaten!.unbekannt.has(gezeigt[i - 1].id));
                let unter = typName(o.typ);
                if (o.herkunft === 'gruppe' && gmGesamt && o.gruppeId !== null) unter += ` · ${gruppenName(o.gruppeId)}`;
                else if (o.herkunft === 'geheim') unter += ' · geheim';
                else if (o.herkunft === 'aufgedeckt') unter += ' · teilweise aufgedeckt';
                const treffer = fKategorien.size ? o.eintraege.filter((e) => fKategorien.has(e.kategorie)) : [];
                if (treffer.length) unter += ` · ${treffer.map((e) => e.titel || '…').join(', ')}`;
                else if (o.eintraege.length) unter += ` · ${o.eintraege.length} ${o.eintraege.length === 1 ? 'Eintrag' : 'Einträge'}`;
                const nKarten = kartenAmOrt(o.id).length;
                if (nKarten) unter += ` · ${nKarten} ${nKarten === 1 ? 'Karte' : 'Karten'}`;
                return (
                  <Fragment key={o.id}>
                  {ersterUnbekannter && blick !== null && (
                    <div className="wk-trennlinie wk-trennlinie--liste">Für {gruppenName(blick)} unbekannt</div>
                  )}
                  <button
                    type="button"
                    className={`wk-zeile${o.id === gewaehlt ? ' wk-zeile--gewaehlt' : ''}${unbekannt ? ' wk-zeile--unbekannt' : ''}`}
                    onClick={() => {
                      if (werkzeug === 'route') fliegeZu(o);
                      else if (werkzeug === 'zusammenfuehren') ortKlick(o.id);
                      else waehle(o.id, true);
                      if (schmal()) leisteSetzen(true, false);
                    }}
                  >
                    <span className={`wk-symbol${istGeheim(o) ? ' wk-symbol--geheim' : ''}`} style={{ ['--c' as string]: farbeVon(o) }}>
                      <Glyphe k={o.typ} />
                    </span>
                    <span className="wk-zeile-text">
                      <span className="wk-zeile-name">{blickDaten?.namen.get(o.id) ?? o.name}</span>
                      <span className="wk-zeile-unter">{unter}</span>
                    </span>
                  </button>
                  </Fragment>
                );
              })}
            </div>
          </section>
        </aside>

        <section
          className={`wk-kartenbox${gewaehlterOrt || werkzeug === 'route' || gewaehlteZf ? ' wk-kartenbox--detail' : ''}${blick !== null ? ' wk-kartenbox--blick' : ''}`}
          style={blick !== null ? { ['--wk-blick' as string]: gruppenFarbe(blick) } : undefined}
        >

          {karte.kachelVersion > 0 ? (
            <Karte
              ref={karteRef}
              karte={karte}
              orte={gezeigt}
              gewaehlt={gewaehlt}
              fadenkreuz={!!werkzeug}
              linien={linien}
              onOrtKlick={ortKlick}
              onKartenKlick={(p, mod) => void kartenKlick(p, mod)}
              onKartenMenue={gmGesamt && !werkzeug && !nurTouch() ? formMenueOeffnen : undefined}
              onZoom={(z) => {
                setZoom(z);
                setFormMenue(null);
              }}
              unbekannt={blickDaten?.unbekannt}
              namen={blickDaten?.namen}
              abweichend={gmGesamt ? abweichendeOrte : undefined}
              formen={formen}
              entwurf={entwurf}
              onEntwurfSchliessen={zeichnenFertig}
              onEntwurfFertig={zeichnenFertig}
              bearbeitung={bearbeitung}
              onFormAendern={(a) => void formenAendern(a)}
              onEditorFehler={setFehler}
            />
          ) : (
            <div className="wk-hinweisseite">
              <p>{planKarte ? 'Für diesen Ortsplan gibt es noch kein Bild.' : 'Für diese Karte ist noch kein Bild hochgeladen.'}</p>
              {darfBearbeiten && planKarte && (
                <button type="button" className="primary" disabled={planBildLaeuft} onClick={() => void bildErneuern()}>
                  {planBildLaeuft ? 'Wird gezeichnet …' : 'Bild erneuern'}
                </button>
              )}
              {darfBearbeiten && bildKarte && (
                <button type="button" className="primary" onClick={() => setBildDialog('ersetzen')}>Kartenbild hochladen</button>
              )}
            </div>
          )}
          <button
            type="button"
            className="wk-griff"
            title="Seitenleiste öffnen"
            aria-label="Seitenleiste öffnen"
            tabIndex={leisteZu ? 0 : -1}
            onClick={() => leisteSetzen(false)}
          >
            »
          </button>
          {massstab && karte.kachelVersion > 0 && (
            <div className="wk-massstab" aria-label={`Maßstab: ${massstab.text}`}>
              <span>{massstab.text}</span>
              <div className="wk-massstab-balken" style={{ width: massstab.px }} />
            </div>
          )}
          {(werkzeug === 'zeichnen' || werkzeug === 'bearbeiten') && zeichenModus && (
            <KuerzelLegende
              modus={zeichenModus.art}
              zu={kuerzelZu}
              setzeZu={(zu) => {
                setKuerzelZu(zu);
                schreib(SPEICHER.kuerzelZu, zu ? '1' : '0');
              }}
            />
          )}
          {fehler && (
            <div className="wk-fehlerleiste" role="alert">
              {fehler}
              <button type="button" className="wk-linkknopf" onClick={() => setFehler('')}>schließen</button>
            </div>
          )}
          {werkzeug === 'route' && (
            <Reise
              etappen={etappen}
              setEtappen={setEtappen}
              rastAlle={rastAlle}
              setRastAlle={(n) => routeAendern({ rastAlle: n })}
              kmProPx={karte.kmProPx}
              gruppen={gruppen}
              gruppeId={istGm ? blick : (ansicht ?? null)}
              istGm={istGm}
              userId={user.id}
              onSchliessen={() => setWerkzeug(null)}
            />
          )}
          {formMenue && (
            <FormMenue
              {...formMenue}
              onSchliessen={() => setFormMenue(null)}
              onWahl={(e) => {
                setFormMenue(null);
                setGewaehlt(null); // the shape panel takes the place panel's slot
                setEinzelForm({ ebeneId: e.ebeneId, formId: e.formId });
              }}
            />
          )}
          {gewaehlteZf && panelEbene && (
            <FormPanel
              key={gewaehlteZf.form.id}
              ebene={panelEbene}
              zf={gewaehlteZf}
              blick={blick}
              gruppen={gruppen}
              onAktualisiert={(e) => ebeneErsetzen(e)}
              onFehler={setFehler}
              onSchliessen={() => {
                setGewaehlteForm(null);
                setEinzelForm(null);
              }}
            />
          )}
          {gewaehlterOrt && werkzeug !== 'route' && (
            <Detail
              key={gewaehlterOrt.id}
              ort={gewaehlterOrtKanon ?? gewaehlterOrt}
              ansicht={ansicht ?? null}
              gmGesamt={gmGesamt}
              blick={blick}
              karteBekannt={karteBekannt}
              gruppen={gruppen}
              dKategorien={dKategorien}
              setDKategorien={setDKategorien}
              onSchliessen={() => {
                setGewaehlt(null);
                if (werkzeug === 'zusammenfuehren') setWerkzeug(null);
              }}
              onAktualisiert={nachSchreiben}
              onFehler={setFehler}
              onVerschieben={() => setWerkzeug('verschieben')}
              onZusammenfuehren={() => setWerkzeug('zusammenfuehren')}
              zusammenfuehren={
                werkzeug === 'zusammenfuehren'
                  ? { ziele: naheZiele, onZiel: setZusammenZiel, onAbbrechen: () => setWerkzeug(null) }
                  : null
              }
              onRouteAbHier={() => {
                setEtappen([neueEtappe({ x: gewaehlterOrt.x, y: gewaehlterOrt.y, ortId: gewaehlterOrt.id })]);
                setWerkzeug('route');
              }}
              istGm={istGm}
              karten={kartenAmOrt(gewaehlterOrt.id)}
              onKarteOeffnen={(id) => navigate(`/karte/${id}`)}
              onKartenGeaendert={kartenNeu}
            />
          )}
        </section>
      </div>

      <OrtDialog
        offen={!!neuerOrt}
        titel="Neuer Ort"
        start={{ name: '', typ: 'sonstiges' as OrtTyp }}
        hinweis={
          gmGesamt
            ? blick !== null
              ? `Der Ort ist für die Spielleitung und ${gruppenName(blick)} sichtbar.`
              : 'Der Ort ist zunächst nur für die Spielleitung sichtbar.'
            : `Der Ort gehört ${gruppenName(ansicht ?? 0)}.`
        }
        onAbbrechen={() => setNeuerOrt(null)}
        onSpeichern={async (d) => {
          // With the lens on, the new GM place is revealed to that group in the same request.
          const aufdecken = gmGesamt && blick !== null ? { aufdecken: blick } : {};
          const o = await legeOrtAn(karte.id, ansicht ?? null, { ...neuerOrt!, ...d, ...aufdecken });
          setNeuerOrt(null);
          setWerkzeug(null);
          nachSchreiben(o);
          if (o) waehle(o.id);
        }}
      />
      <BestaetigenDialog
        offen={!!zusammenOrt && !!gewaehlterOrt}
        titel="Orte zusammenführen"
        knopf="Zusammenführen"
        zeilen={zusammenZeilen}
        onAbbrechen={() => setZusammenZiel(null)}
        onBestaetigen={async () => {
          const quelle = gewaehlterOrt!;
          const ziel = await fuehreOrtZusammen(quelle.id, zusammenOrt!.id);
          setZusammenZiel(null);
          setWerkzeug(null);
          nachSchreiben(ziel, quelle.id);
          if (ziel) waehle(ziel.id, true);
          // Maps hanging on the group place moved along.
          await kartenNeu();
        }}
      />
      <MassstabDialog
        px={messPx}
        kmProPx={karte.kmProPx}
        startEinheit={unterkarte ? 'm' : 'km'}
        onAbbrechen={() => setMesspunkte([])}
        onSpeichern={async (kmProPx) => {
          await aendereKarte(karte.id, ansicht ?? null, { kmProPx });
          await kartenNeu();
          setWerkzeug(null);
        }}
      />
      <KartenbildDialog
        offen={bildDialog === 'neu'}
        neueKarte
        startName=""
        onAbbrechen={() => setBildDialog(null)}
        onHochladen={async ({ name, datei }) => {
          const k = await legeKarteAn(name);
          await ladeKartenbildHoch(k.id, null, datei);
          await kartenNeu();
          setBildDialog(null);
          navigate(`/karte/${k.id}`);
        }}
      />
      <KartenbildDialog
        offen={bildDialog === 'ersetzen'}
        neueKarte={false}
        onAbbrechen={() => setBildDialog(null)}
        onHochladen={async ({ datei }) => {
          await ladeKartenbildHoch(karte.id, ansicht ?? null, datei);
          await kartenNeu();
          setBildDialog(null);
        }}
      />
      <NameDialog
        offen={umbenennen}
        titel="Karte umbenennen"
        start={karte.name}
        onAbbrechen={() => setUmbenennen(false)}
        onSpeichern={async (name) => {
          await aendereKarte(karte.id, ansicht ?? null, { name });
          await kartenNeu();
          setUmbenennen(false);
        }}
      />
      <NameDialog
        offen={neueEbene}
        titel={blick !== null ? `Neue Ebene nur für ${gruppenName(blick)}` : 'Neue Ebene'}
        start=""
        onAbbrechen={() => setNeueEbene(false)}
        onSpeichern={async (name) => {
          const fuer = schluessel;
          ebeneErsetzen(await legeEbeneAn(karte.id, name, blick), fuer);
          setNeueEbene(false);
          if (ebenenZu) {
            setEbenenZu(false);
            schreib(SPEICHER.ebenenZu, '0');
          }
        }}
      />
      <FormDialog
        offen={formDialog}
        art={zeichenArt ?? 'flaeche'}
        ebene={zeichenEbene}
        zeitlinie={blick !== null ? gruppenName(blick) : null}
        onAbbrechen={() => setFormDialog(false)}
        onSpeichern={formSpeichern}
      />
    </div>
  );
}
