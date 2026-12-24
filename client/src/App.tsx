import { Suspense, createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { UserInfo } from '@shared/types';
import { apiGet, apiPost, setUnauthorizedHandler } from './api';
import LoginPage from './pages/Login';
import CharaktereePage from './pages/Charaktere';
import GruppenPage from './pages/Gruppen';
import ProfilPage from './pages/Profil';
import CharacterPage from './pages/Character';
import HomePage from './pages/Home';
import { InventarSuche } from './components/InventarSuche';
import ModeToggle from './components/ModeToggle';
import NavMenu from './components/NavMenu';
import ProfileMenu from './components/ProfileMenu';
import WikiNavLink from './wiki/NavLink';
import { WikiNewsProvider } from './wiki/news';
import { KatalogeProvider } from './live/kataloge';
import { OverviewProvider } from './components/overview';
import { RequestsProvider, PendingBadge } from './components/requests';
import { DicePanelProvider, useDicePanel } from './components/dice/DicePanelProvider';
import { WartungProvider } from './components/wartung';
import { NeuigkeitenProvider } from './components/Neuigkeiten';
import { NeustartOverlay } from './components/NeustartOverlay';
import { Fehlergrenze, Fehlerseite } from './components/Fehlergrenze';
import { useScrollMerker } from './components/scrollMerker';
import WichtigerWurfOverlay from './components/dice/WichtigerWurfOverlay';
import KonamiPartyOverlay from './components/KonamiPartyOverlay';
import DicePanel from './components/dice/DicePanel';
import BannerFx from './components/BannerFx';
import { useTopbarHeight } from './components/stickyChrome';
import { isKnownTheme, useAnimations, useChatFontSize, useDiceIcons, useMode, useTheme } from './theme';
import type { ChatFontSize, Mode } from './theme';
import { reportEasterEggFound } from './easterEggs';
import { lazyPage } from './lazyPage';

// Rarely-first-visited, heavy pages load on demand (own chunks). Character stays
// static on purpose: the dice dock and every sheet tab import from it anyway, so
// splitting it would not shrink the first load.
const AdminPage = lazyPage(() => import('./pages/Admin'));
const GroupPage = lazyPage(() => import('./pages/Group'));
const GroupOverviewPage = lazyPage(() => import('./pages/GroupOverview'));
const VirtualTablePage = lazyPage(() => import('./pages/VirtualTable'));
const ChangelogPage = lazyPage(() => import('./pages/Changelog'));
const EinstellungenPage = lazyPage(() => import('./pages/Einstellungen'));
const WikiRoutes = lazyPage(() => import('./wiki/Routes'));
const WeltkartePage = lazyPage(() => import('./pages/Weltkarte'));
const KalenderPage = lazyPage(() => import('./pages/Kalender'));

// Geheimer "Chaos"-Modus (TODO.md „Secret chaos mode easter egg"): 5x schnell
// auf den banner-fx-Streifen klicken löst kurzzeitig eine grelle, absichtlich
// unpassende Farbwelt aus. Bewusst NICHT Teil von THEMES (theme.ts) — ein Gag,
// keine wählbare/gespeicherte Farbwelt.
// Vorerst ABGESCHALTET: reportEasterEggFound() ist noch ein Stub (kein
// Server, kein Tracker — siehe TODO.md „Easter egg tracker"). Wer das Ei
// jetzt schon findet, würde einen ungetrackten Vorsprung haben, sobald die
// Rangliste live geht. Auf true stellen, sobald der Tracker steht.
const CHAOS_MODE_ENABLED = true;
const CHAOS_THEME_ID = 'chaos';
const CHAOS_CLICKS_NEEDED = 5;
const CHAOS_CLICK_WINDOW_MS = 1500;
const CHAOS_DURATION_MS = 12000;

// Geheimer "Kopfüber"-Modus (Schwester-Ei zum Chaos-Modus): 3x schnell auf
// die Kompassrose der Startseite klicken dreht die ganze Oberfläche für die
// Session auf den Kopf — bewusst OHNE Timeout, bleibt bis zum nächsten Klick
// oder Reload so (kein localStorage: muss weder Reload noch Gerät überleben).
// Ausgenommen der virtuelle Tisch (data-flip-suspended in App/styles/*) —
// eine gespiegelte Kartenansicht würde dort tatsächlich stören, nicht nur
// albern sein. Gleiche Abschalt-Begründung wie beim Chaos-Modus oben.
const UPSIDE_DOWN_ENABLED = true;
const UPSIDE_DOWN_CLICKS_NEEDED = 3;
const UPSIDE_DOWN_CLICK_WINDOW_MS = 1500;

interface AuthContextValue {
  user: UserInfo;
  refresh: () => void;
}
const AuthContext = createContext<AuthContextValue | null>(null);
export const useAuth = () => useContext(AuthContext)!;

// Die persönlichen Anzeige-Einstellungen (Standard-Farbwelt, hell/dunkel,
// Animation) leben in App. Damit die Einstellungen-Seite dieselbe Quelle nutzt
// (statt einer zweiten, nicht synchronen Kopie), werden Werte + Setter über
// einen Kontext gereicht.
export interface ThemeControls {
  theme: string;
  setTheme: (id: string) => void;
  mode: Mode;
  setMode: (m: Mode) => void;
  anim: boolean;
  setAnim: (on: boolean) => void;
  diceIcons: boolean;
  setDiceIcons: (on: boolean) => void;
  chatFontSize: ChatFontSize;
  setChatFontSize: (id: ChatFontSize) => void;
  // Farbwelt des gerade geöffneten Charakters. Solange gesetzt (und bekannt),
  // überschreibt sie die persönliche Vorgabe — für Farbe UND Animation. Die
  // Charakterseite setzt sie beim Öffnen und räumt sie beim Verlassen wieder ab.
  setOverrideTheme: (id: string | null) => void;
}
const ThemeControlsContext = createContext<ThemeControls | null>(null);
export const useThemeControls = () => useContext(ThemeControlsContext)!;

// Immer sichtbar (der Chatraum ist jetzt eine eigene Auswahl, nicht von der
// gerade betrachteten Seite abhängig) — außer eine Seite blendet ihn bewusst
// aus (DicePanelProvider.setHidden), z. B. eine künftige eigene Chat-Seite.
function DicePanelDock() {
  const { hidden } = useDicePanel();
  if (hidden) return null;
  return <DicePanel />;
}

export default function App() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  // Farbthema app-weit anwenden (auch auf der Anmeldeseite). Muss vor den
  // frühen returns stehen, damit die Hook-Reihenfolge stabil bleibt.
  const [theme, setTheme] = useTheme();
  const [mode, setMode] = useMode();
  const [anim, setAnim] = useAnimations();
  const [diceIcons, setDiceIcons] = useDiceIcons();
  const [chatFontSize, setChatFontSize] = useChatFontSize();
  // Überschreibende Farbwelt eines geöffneten Charakters (null = persönliche
  // Vorgabe). Die angezeigte Farbwelt treibt data-theme UND die Kopf-Animation,
  // damit auf der Charakterseite beides zur Charakter-Farbwelt passt.
  const [overrideTheme, setOverrideTheme] = useState<string | null>(null);
  const displayTheme = overrideTheme && isKnownTheme(overrideTheme) ? overrideTheme : theme;
  // Chaos-Modus: eigener Schalter statt über setTheme/setOverrideTheme, damit
  // er weder persistiert noch die Charakter-Override-Farbwelt anfasst — läuft
  // rein am displayTheme vorbei und legt sich nach Ablauf selbst wieder ab.
  const [chaosMode, setChaosMode] = useState(false);
  const chaosClicksRef = useRef<number[]>([]);
  const chaosTimeoutRef = useRef<number | undefined>(undefined);
  const appliedTheme = chaosMode ? CHAOS_THEME_ID : displayTheme;
  useEffect(() => {
    document.documentElement.dataset.theme = appliedTheme;
  }, [appliedTheme]);
  useEffect(() => () => window.clearTimeout(chaosTimeoutRef.current), []);
  const handleBannerClick = () => {
    if (!CHAOS_MODE_ENABLED || chaosMode) return;
    const now = Date.now();
    const recent = [...chaosClicksRef.current, now].filter((t) => now - t <= CHAOS_CLICK_WINDOW_MS);
    chaosClicksRef.current = recent;
    if (recent.length < CHAOS_CLICKS_NEEDED) return;
    chaosClicksRef.current = [];
    setChaosMode(true);
    reportEasterEggFound('chaos-mode');
    window.clearTimeout(chaosTimeoutRef.current);
    chaosTimeoutRef.current = window.setTimeout(() => setChaosMode(false), CHAOS_DURATION_MS);
  };
  // Kopfüber-Modus: eigener Schalter, kein Timeout (bleibt bis zum nächsten
  // Klick oder Reload). data-flip-suspended setzt den virtuellen Tisch davon
  // aus — location.pathname statt einer Route-spezifischen Prop, weil der
  // Wrapper hier ganz oben sitzt, weit außerhalb der Tisch-Seite selbst.
  const [upsideDown, setUpsideDown] = useState(false);
  const upsideDownClicksRef = useRef<number[]>([]);
  const location = useLocation();
  useScrollMerker();
  const isVttRoute = location.pathname.endsWith('/tisch');
  useEffect(() => {
    document.documentElement.dataset.orientation = upsideDown ? 'flipped' : 'normal';
  }, [upsideDown]);
  const handleCompassClick = () => {
    if (!UPSIDE_DOWN_ENABLED) return;
    const now = Date.now();
    const recent = [...upsideDownClicksRef.current, now].filter((t) => now - t <= UPSIDE_DOWN_CLICK_WINDOW_MS);
    upsideDownClicksRef.current = recent;
    if (recent.length < UPSIDE_DOWN_CLICKS_NEEDED) return;
    upsideDownClicksRef.current = [];
    setUpsideDown((v) => !v);
    reportEasterEggFound('upside-down');
  };
  // Die Kopfleiste klebt oben; was darunter kleben soll, braucht ihre Höhe.
  const topbarRef = useTopbarHeight();

  // Schmal (≤700px) steckt die Navigation hinter einem Menüknopf. Das Feld
  // schließt sich bei jedem Seitenwechsel, per Escape und per Tipp daneben.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest('.topbar-panel, .topbar-burger')) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const refresh = () => {
    apiGet<UserInfo>('/api/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  };
  useEffect(refresh, []);
  // Bei abgelaufener Sitzung (401) zurück zur Anmeldung
  useEffect(() => setUnauthorizedHandler(() => setUser(null)), []);

  if (loading) return <main className="muted">Lade…</main>;
  if (!user) return <LoginPage onLogin={(u) => setUser(u)} />;

  const logout = async () => {
    await apiPost('/api/logout');
    setUser(null);
    navigate('/');
  };

  return (
    <AuthContext.Provider value={{ user, refresh }}>
      <ThemeControlsContext.Provider
        value={{ theme, setTheme, mode, setMode, anim, setAnim, diceIcons, setDiceIcons, chatFontSize, setChatFontSize, setOverrideTheme }}
      >
      <KatalogeProvider>
      <OverviewProvider>
      <RequestsProvider enabled={user.isGm || user.isAdmin}>
      {/* Für alle: das Wiki gehört jedem, und das Abzeichen zählt, was seit dem
          letzten Blick in die Änderungen dazugekommen ist. */}
      <WikiNewsProvider>
      {/* Umschließt den DicePanelProvider, damit dessen Socket die Wartungs-
          Ansage direkt weiterreichen kann. */}
      <WartungProvider>
      <DicePanelProvider>
      <NeuigkeitenProvider>
      {/* Chaos-Hue-Animation (styles/*) hängt an dieser Hülle, NICHT an body:
          filter macht sein Element zum containing block für position:fixed-
          Nachkommen, und der Würfel-Dock/die Overlays unten sind bewusst
          außerhalb dieser Hülle, damit sie beim Scrollen während des Chaos-
          Fensters weiter am echten Viewport kleben. */}
      <div className="chaos-hue-wrap orientation-wrap" data-flip-suspended={isVttRoute ? 'true' : undefined}>
      <header className="topbar" ref={topbarRef}>
        <div className="banner-fx" aria-hidden="true" onClick={handleBannerClick}>
          {/* animate mit in den Key: ändert der Nutzer den Schalter, baut sich
              der Effekt neu auf (Schleife ⇄ Standbild). */}
          <BannerFx key={`${appliedTheme}-${anim}`} theme={appliedTheme} animate={anim} />
        </div>
        {/* Wortmarke → Startseite. „Zeitenkompass": der Kompass, der die aus
            ihrer Zeit gefallenen Helden von Zeitenfall orientiert. */}
        <Link to="/" className="wordmark">Zeitenkompass</Link>
        {/* Auf dem Desktop ist .topbar-panel `display: contents` — die Einträge
            liegen dann wie früher direkt in der Leiste (Reihenfolge über `order`
            in styles/*, weil der Hell/Dunkel-Schalter außerhalb sitzt). Schmal
            wird es das Aufklappfeld unter der Leiste. */}
        <div className={`topbar-panel${menuOpen ? ' open' : ''}`} id="topbar-panel">
          <NavMenu kind="charaktere" />
          <NavMenu kind="gruppen" />
          {/* Inhalt zuerst, Verwaltung danach — das Wiki gehört zu den Inhalten. */}
          <WikiNavLink />
          <Link to="/karte">Karte</Link>
          <Link to="/kalender">Kalender</Link>
          {/* Spielleiter verwalten zusätzlich Kataloge & Nutzer. „Einstellungen"
              liegt für alle Rollen im Profil-Flyout (unten) — und ist vom
              Charakterbogen aus direkt erreichbar. Route bleibt intern /verwaltung. */}
          {(user.isGm || user.isAdmin) && (
            <Link to="/verwaltung" className="nav-badge-host">
              Kataloge &amp; Nutzer
              <PendingBadge />
            </Link>
          )}
          <div className="spacer" />
          <Link to="/changelog" className="topbar-changelog">Changelog</Link>
          {/* Der Name: Profil + Einstellungen als Flyout. Im Aufklappfeld gibt es
              keine Flyouts (Hover-Menüs taugen nicht für Touch); dort stehen
              Einstellungen und Kaffeekasse als eigene Zeilen. */}
          <ProfileMenu />
          <Link to="/einstellungen" className="topbar-mobile-only">Einstellungen</Link>
          <a className="topbar-mobile-only" href="https://paypal.me/ItsADom" target="_blank" rel="noopener noreferrer">
            Kaffeekasse
          </a>
          <button className="topbar-logout" onClick={logout}>Abmelden</button>
        </div>
        {/* Hell/Dunkel liegt für ALLE direkt in der Kopfleiste; die Farbwelt-
            Auswahl (Farbwelt + Animation) ist auf die Einstellungen-Seite gewandert. */}
        <InventarSuche />
        <ModeToggle />
        <button
          type="button"
          className="topbar-burger"
          aria-label="Menü"
          aria-expanded={menuOpen}
          aria-controls="topbar-panel"
          onClick={() => setMenuOpen((o) => !o)}
        >
          {menuOpen ? '✕' : '☰'}
        </button>
      </header>
      <main>
        <Fehlergrenze ersatz={<Fehlerseite />}>
        <Suspense fallback={<p className="muted">Lade…</p>}>
        <Routes>
          <Route path="/" element={<HomePage onCompassClick={handleCompassClick} />} />
          <Route path="/charaktere" element={<CharaktereePage />} />
          <Route path="/gruppen" element={<GruppenPage />} />
          <Route path="/profil" element={<ProfilPage />} />
          <Route path="/verwaltung" element={user.isGm || user.isAdmin ? <AdminPage /> : <Navigate to="/charaktere" />} />
          {/* Einstellungen stehen auch dem Spielleiter offen (u. a. für die
              Farbwelt); die Seite selbst beschränkt ihn serverseitig auf
              die eigenen Charaktere (owner_user_id), nie auf fremde. */}
          <Route path="/einstellungen" element={<EinstellungenPage />} />
          <Route path="/gruppe/:id" element={<GroupPage />} />
          <Route path="/gruppe/:id/uebersicht" element={user.isGm ? <GroupOverviewPage /> : <Navigate to="/charaktere" />} />
          {/* Virtueller Tisch: eine Seite für beide Gruppenarten (wie GroupPage
              schon, siehe dort), die Route selbst unterscheidet nicht — group.isTemp
              aus den geladenen Daten entscheidet über Beschriftung/Rücksprung. */}
          <Route path="/gruppe/:id/tisch" element={<VirtualTablePage />} />
          {/* Event-Gruppen bekamen bislang keine eigene Spielerseite — nur die
              GM-Übersicht und den Chat-Dock-Raumwähler. GroupPage bedient beide
              Gruppenarten schon serverseitig (group.isTemp), also reicht die
              zweite Route auf dieselbe Komponente. */}
          <Route path="/event/:id" element={<GroupPage />} />
          <Route path="/event/:id/uebersicht" element={user.isGm ? <GroupOverviewPage /> : <Navigate to="/charaktere" />} />
          <Route path="/event/:id/tisch" element={<VirtualTablePage />} />
          <Route path="/charakter/:id" element={<CharacterPage />} />
          <Route path="/charakter/:id/zauber-faehigkeiten" element={<AbilityManagerRedirect />} />
          {/* Splat-Route: das Wiki bringt seine eigenen Unterrouten mit. Steht
              vor dem Auffang-* darunter. */}
          <Route path="/wiki/*" element={<WikiRoutes />} />
          <Route path="/karte" element={<WeltkartePage />} />
          <Route path="/karte/:id" element={<WeltkartePage />} />
          <Route path="/kalender" element={<KalenderPage />} />
          <Route path="/changelog" element={<ChangelogPage />} />
          <Route path="*" element={<Navigate to="/charaktere" />} />
        </Routes>
        </Suspense>
        </Fehlergrenze>
      </main>
      </div>
      {/* Dock and overlays apart from the page: a crash in one leaves the other. */}
      <Fehlergrenze
        ersatz={
          <button type="button" className="small dock-abgestuerzt" onClick={() => window.location.reload()}>
            Chat abgestürzt: neu laden
          </button>
        }
      >
      <DicePanelDock />
      {/* Over the dock (which it ends by flying into), but under the restart
          screen: a redeploy beats any performance. */}
      <WichtigerWurfOverlay />
      {/* Geheimes Easter Egg (Konami-Code) — siehe KonamiPartyOverlay.tsx.
          Hört global auf die Tastatur, nicht nur im Chat-Eingabefeld. */}
      <KonamiPartyOverlay />
      </Fehlergrenze>
      {/* Ganz zuletzt und außerhalb von <main>: der Wartebildschirm muss alles
          überdecken, den Würfel-Dock eingeschlossen. */}
      <NeustartOverlay />
      </NeuigkeitenProvider>
      </DicePanelProvider>
      </WartungProvider>
      </WikiNewsProvider>
      </RequestsProvider>
      </OverviewProvider>
      </KatalogeProvider>
      </ThemeControlsContext.Provider>
    </AuthContext.Provider>
  );
}

// The former „Zauber & Fähigkeiten verwalten" page is gone (spells and
// abilities are edited in their tabs now); old links and bookmarks land on the
// matching tab instead.
function AbilityManagerRedirect() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const params = new URLSearchParams({ tab: searchParams.get('from') === 'Fähigkeiten' ? 'Fähigkeiten' : 'Zauber' });
  const sheet = searchParams.get('sheet');
  if (sheet) params.set('sheet', sheet);
  return <Navigate replace to={`/charakter/${id}?${params}`} />;
}
