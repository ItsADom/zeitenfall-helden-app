import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BUILTIN_TAB_LABELS, defaultTabKeys, dynTabId, orderTabKeys } from '@shared/tabOrder';
import { wikiSlug } from '@shared/wikiSlug';
import { apiGet, apiPut } from '../api';
import { useAuth } from '../App';
import CharacterSidebar from '../components/CharacterSidebar';
import { CompanionOwnerLine, SidebarCompanions } from '../components/Companions';
import { LinkedBanner, SheetSwitcher, sheetLabel } from '../components/SheetSwitcher';
import type { LinkedHint } from '../components/SheetSwitcher';
import { tabKeyDomain } from '@shared/sheetDomains';
import { ladeZiele } from '../wiki/api';
import type { Catalogs, FullData, LanguageCatalogRow, LanguageScriptLink, RaceCatalogRow, TalentCatalogRow } from '../components/charSheet';
import { CharCtx, familieVon, useCharSheet, useChar } from '../components/charSheet';
import { DisplayModeProvider } from '../components/displayMode';
import { useCharHeadHeight, useTabsHeight } from '../components/stickyChrome';
import { TableLayoutProvider } from '../components/tableLayout';
import ContentTabView from '../tabs/Sektionen';
import HeldenbriefTab from '../tabs/Heldenbrief';
import InventarTab from '../tabs/Inventar';
import AusruestungTab from '../tabs/Ausruestung';
import TalenteTab from '../tabs/Talente';
import WaffenNeuTab from '../tabs/WaffenNeu';
import ZauberTab from '../tabs/Zauber';
import FaehigkeitenTab from '../tabs/Faehigkeiten';
import VorteileTab from '../tabs/Vorteile';
import KoerperTab from '../tabs/Koerper';
import SprachenTab from '../tabs/Sprachen';
import SummaryView from '../tabs/Summary';

// pages/Character.tsx bleibt die Seite: Reiterleiste/-reihenfolge, Druckmodus,
// „Ansehen als", Namensbearbeitung, Tabellenbreiten, Scroll-Erinnerung, die
// klebenden Höhenmessungen. Laden, Katalog, entprelltes Speichern und die
// Würfel-Kontexte sitzen in components/charSheet.tsx (useCharSheet) — extrahiert,
// damit die virtuelle Tischplatte dieselbe Seitenleiste einbinden kann, ohne
// die Pool-Rechnung und den Speicherpfad ein zweites Mal zu bauen.
//
// useChar()/CharCtx selbst bleiben unverändert re-exportiert, damit die gute
// Handvoll Reiter- und Seitenleisten-Dateien, die nur `useChar` importieren,
// keine Änderung brauchen.
export { useChar };
export type { Catalogs, FullData, LanguageCatalogRow, LanguageScriptLink, RaceCatalogRow, TalentCatalogRow };


// Tabs whose values are typed straight into the page and saved at once: only
// they are guarded by „Bearbeiten" (free content tabs too, see `geschuetzt`).
// Everywhere else changes go through a dialog with „Speichern", an explicit
// tool or a two-click button, so there is nothing to guard.
const GESCHUETZTE_REITER = new Set(['Heldenbrief', 'Talente', 'Sprachen']);

const bearbeitenKey = (charId: number) => `bogen.bearbeiten:${charId}`;
const bearbeitenGemerkt = (charId: number) => {
  try {
    return sessionStorage.getItem(bearbeitenKey(charId)) === '1';
  } catch {
    return false;
  }
};

export default function CharacterPage() {
  const { id } = useParams();
  const charId = Number(id);
  const { user } = useAuth();

  // Entwickler-Vorschau „Ansehen als": 0 = normal, sonst die Nutzer-ID. Steuert
  // welchen Blickwinkel useCharSheet lädt (?asUser=…) — deshalb hier oben, vor
  // dem Hook-Aufruf.
  const canViewAs = !!user.isGm && !!user.devViewAs;
  const [viewAs, setViewAs] = useState(0);
  const [viewUsers, setViewUsers] = useState<{ id: number; displayName: string }[]>([]);

  useEffect(() => {
    if (canViewAs) apiGet<{ id: number; displayName: string }[]>('/api/admin/users').then(setViewUsers).catch(() => {});
  }, [canViewAs]);

  // Betrachteter Bogen (?sheet=): ohne Angabe der aktive. Unabhängig davon, welcher Bogen
  // gerade im Spiel ist (siehe SheetSwitcher).
  const [searchParams, setSearchParams] = useSearchParams();
  const sheetParam = Number(searchParams.get('sheet')) || undefined;

  const {
    sheetId, info, access, summary, data, stats, catalogs, loading, error,
    update, sektionen, setTableWidths, moveItem, flush, reload, saveState, rollCtx, requestCtx,
  } = useCharSheet(charId, viewAs || undefined, sheetParam);

  // Aktiver Reiter: normalerweise der Heldenbrief, aber ein ?tab=-Parameter
  // (z. B. beim Zurückkommen aus der Zauber-Verwaltung) landet direkt dort.
  const [activeKey, setActiveKey] = useState<string>(searchParams.get('tab') || 'Heldenbrief');
  // Gemerkte Scroll-Position je Reiter (nur in dieser Sitzung): beim Wechsel wird
  // die des verlassenen Reiters gesichert und die des neuen wiederhergestellt.
  const scrollByTab = useRef<Record<string, number>>({});
  // Reiter wechseln: aktuelle Scroll-Position sichern, Reiter setzen und in die
  // URL schreiben (replace — keine History-Flut), damit ein Neuladen/Deep-Link
  // beim richtigen Reiter bleibt.
  const selectTab = (key: string) => {
    if (key === activeKey) return;
    scrollByTab.current[activeKey] = window.scrollY;
    setActiveKey(key);
    const next = new URLSearchParams(searchParams);
    next.set('tab', key);
    setSearchParams(next, { replace: true });
  };
  const [printing, setPrinting] = useState(false);
  // Read-only is the normal state on the tabs in GESCHUETZTE_REITER; editing is
  // switched on there on purpose. Remembered per character until the browser
  // tab is closed, so a reload in the middle of levelling up doesn't end it.
  const [bearbeiten, setBearbeiten] = useState<Record<number, boolean>>({});
  const gemerkt = bearbeiten[charId] ?? bearbeitenGemerkt(charId);
  const merkeBearbeiten = (an: boolean) => {
    setBearbeiten((b) => ({ ...b, [charId]: an }));
    try {
      if (an) sessionStorage.setItem(bearbeitenKey(charId), '1');
      else sessionStorage.removeItem(bearbeitenKey(charId));
    } catch {
      // Storage blocked: it then only lasts until the next reload.
    }
  };

  // Namensänderung: null = Anzeige, sonst der Entwurf im Eingabefeld.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState('');

  // Die Reiterleiste klebt oben und bricht je nach Anzahl der Reiter um. Was
  // darunter ebenfalls kleben soll, muss ihre tatsächliche Höhe kennen.
  const tabsRef = useTabsHeight();

  // Die Kopfzeile des Bogens (Name/Spieler/Gruppe/Bearbeiten) klebt zwischen
  // Kopf- und Reiterleiste. Ihre Höhe wird gemessen, damit die darunter
  // klebenden Leisten (Reiter, Tabellenköpfe, Talentsuche) korrekt versetzt sind.
  const charHeadRef = useCharHeadHeight();

  const viewAsBar = canViewAs ? (
    <div className="viewas-bar">
      <span className="viewas-tag">DEV</span>
      <label>Ansehen als</label>
      <select value={viewAs} onChange={(e) => setViewAs(Number(e.target.value))}>
        <option value={0}>— normal ({user.displayName})</option>
        {viewUsers
          .filter((u) => u.id !== user.id)
          .map((u) => (
            <option key={u.id} value={u.id}>
              {u.displayName}
            </option>
          ))}
      </select>
      {viewAs !== 0 && <span className="muted">Sicht: {access ?? 'kein Zugriff'}</span>}
    </div>
  ) : null;

  // The viewed form is gone (deleted here or elsewhere): back to the active one.
  const bogenWeg = !!error && sheetParam !== undefined;
  useEffect(() => {
    if (!bogenWeg) return;
    setSearchParams(
      (alt) => {
        const next = new URLSearchParams(alt);
        next.delete('sheet');
        return next;
      },
      { replace: true },
    );
  }, [bogenWeg, setSearchParams]);

  // Reiter aus der URL übernehmen — für Zurück/Vorwärts und Deep-Links (z. B. der
  // „Einstellungen"-Zurücklink, der auf ?tab=… zeigt).
  useEffect(() => {
    const t = searchParams.get('tab');
    if (t && t !== activeKey) setActiveKey(t);
  }, [searchParams]);

  // Beim Reiterwechsel die gemerkte Scroll-Position dieses Reiters wiederherstellen
  // (0 = oben, wenn nichts gemerkt ist). Als Layout-Effekt, damit es vor dem Zeichnen
  // greift — Kind-Layout-Effekte (mitwachsende Textfelder) sind da bereits gelaufen.
  useLayoutEffect(() => {
    window.scrollTo(0, scrollByTab.current[activeKey] ?? 0);
  }, [activeKey]);

  // Druck-/PDF-Ansicht: sobald `printing` steht, sind alle Tabs im DOM (je Tab
  // eine Seite, per CSS `break-before`). Nach dem Rendern den Druckdialog öffnen
  // und danach (auch bei Abbruch feuert 'afterprint') wieder aufräumen.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    // Kurzer Timeout, damit die Druckansicht sicher im Layout steht, bevor der
    // Dialog öffnet. Das Aufräumen bricht den ersten Lauf des StrictMode-
    // Doppelaufrufs ab, sodass der Dialog genau einmal erscheint.
    const t = window.setTimeout(() => window.print(), 60);
    return () => {
      window.removeEventListener('afterprint', done);
      window.clearTimeout(t);
    };
  }, [printing]);

  // Link zur Wiki-Seite des Charakters: derselbe Titel wie der Bogen, geprüft
  // per Stapel-Abfrage (kein Seitenaufruf, also keine „gelesen"-Markierung).
  // undefined = noch nicht geprüft (Link wird erst gezeigt, wenn feststeht,
  // ob rot oder blau); string = existierender Titel; null = Seite fehlt.
  const wikiSlugFuerName = info ? wikiSlug(info.name) : null;
  const [wikiZielTitel, setWikiZielTitel] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setWikiZielTitel(undefined);
    if (!wikiSlugFuerName) return;
    let aktuell = true;
    ladeZiele([wikiSlugFuerName])
      .then((res) => {
        if (aktuell) setWikiZielTitel(res.ziele[wikiSlugFuerName] ?? null);
      })
      .catch(() => {
        if (aktuell) setWikiZielTitel(null);
      });
    return () => {
      aktuell = false;
    };
  }, [wikiSlugFuerName]);

  if (error) return <p className="error">{error}</p>;
  // Während eines Wechsels (auch „Ansehen als") sind data/summary kurz null,
  // access hält aber noch die alte Sicht — erst rendern, wenn die passende
  // Nutzlast wirklich da ist, sonst kracht z. B. die Zusammenfassung auf null.
  if (loading || !info || !catalogs) {
    return (
      <>
        {viewAsBar}
        <p className="muted">Lade…</p>
      </>
    );
  }

  if (access === 'summary') {
    return (
      <>
        {viewAsBar}
        <SummaryView info={info} summary={summary as never} />
      </>
    );
  }

  // Kein Zugriff — nur im Ansehen-als-Modus erreichbar (sonst liefert der Server 404).
  if ((access !== 'edit' && access !== 'inspect') || !data) {
    return (
      <>
        {viewAsBar}
        <h1>{info.name}</h1>
        <p className="muted">Dieser Nutzer hätte keinen Zugriff auf diesen Charakter.</p>
      </>
    );
  }
  const inspecting = access === 'inspect';
  const viewedForm = info.sheets?.find((s) => s.id === sheetId);

  // Anderen Bogen betrachten: erst ungespeicherte Änderungen sichern, dann umschalten.
  const viewSheet = async (id: number) => {
    await flush();
    const next = new URLSearchParams(searchParams);
    next.set('sheet', String(id));
    setSearchParams(next, { replace: true });
  };
  // Nach Änderungen an den Formen (anlegen, löschen, aktivieren, umbenennen) nachladen;
  // der „Formen“-Dialog bleibt dabei offen.
  const sheetsChanged = (view?: number) => (view !== undefined ? viewSheet(view) : reload());

  const tabs = data.tabs;

  // Eingebaute und selbst angelegte Reiter in einer Liste — nur so lassen sie
  // sich gemeinsam sortieren. Was der Charakter nicht (mehr) hat, fällt hier
  // heraus; was neu ist, hängt sich hinten an.
  const order = orderTabKeys(defaultTabKeys(tabs.map((t) => t.id)), data.tabOrder ?? []);
  const tabByKey = (key: string) => {
    const tid = dynTabId(key);
    return tid === null ? null : (tabs.find((t) => t.id === tid) ?? null);
  };
  const tabName = (key: string) => tabByKey(key)?.name ?? BUILTIN_TAB_LABELS[key] ?? key;
  // Eine andere Form hat unter Umständen den Reiter nicht, der gerade offen war.
  const shownKey = order.includes(activeKey) ? activeKey : 'Heldenbrief';
  const activeContentTab = tabByKey(shownKey);
  const geschuetzt = !!activeContentTab || GESCHUETZTE_REITER.has(shownKey);
  const kannBearbeiten = geschuetzt && !viewAs && !inspecting;
  const editing = kannBearbeiten && gemerkt;
  // Mehrere Bögen: teilt diese Form den gerade offenen Reiter mit der Grundform?
  const linkedDomain = tabKeyDomain(shownKey);
  const linkedHint: LinkedHint | null =
    !viewedForm || viewedForm.isBase
      ? null
      : activeContentTab?.linked
        ? { kind: 'tab', tabId: activeContentTab.id }
        : linkedDomain && linkedDomain !== 'heldenbrief' && viewedForm.domains?.[linkedDomain]?.mode === 'linked'
          ? { kind: 'domain', domain: linkedDomain }
          : null;

  // Inhalt eines eingebauten Reiters. Selbst angelegte laufen über ContentTabView.
  // Die laufenden Werte (Energien, Psyche, Geld) liegen jetzt in der stets
  // sichtbaren Seitenleiste (CharacterSidebar) — die frühere „Übersicht" als
  // eigener Reiter ist damit überflüssig und entfallen.
  const builtinTab = (key: string) =>
    key === 'Heldenbrief' ? <HeldenbriefTab />
    : key === 'Talente' ? <TalenteTab />
    : key === 'WaffenNeu' ? <WaffenNeuTab />
    : key === 'Sprachen' ? <SprachenTab />
    : key === 'Zauber' ? <ZauberTab />
    : key === 'Fähigkeiten' ? <FaehigkeitenTab />
    : key === 'Inventar' ? <InventarTab />
    : key === 'Ausrüstung' ? <AusruestungTab />
    : key === 'Vorteile' ? <VorteileTab />
    : key === 'Körper' ? <KoerperTab />
    : null;

  // Reiter verwalten (umbenennen, umsortieren, hinzufügen, löschen, Sichtbarkeit)
  // läuft seit 2026-08-10 ausschließlich über die Einstellungen-Seite (Spieler);
  // die Charakterseite zeigt die Reiterleiste nur noch zum Umschalten. Der
  // Spielleiter hat bewusst keinen Zugriff darauf.

  const cancelName = () => {
    setNameDraft(null);
    setNameError('');
  };

  // Der Name hängt nicht an FullData, sondern am Charakter-Datensatz selbst —
  // deshalb nicht über das entprellte Sammel-Speichern, sondern direkt und
  // sofort. Danach steht er in der Datenbank und alle anderen (Spielleiter,
  // Gruppenübersicht) sehen ihn beim nächsten Laden.
  const saveName = async () => {
    const next = (nameDraft ?? '').trim();
    if (!next || next === info.name) {
      cancelName();
      return;
    }
    try {
      await apiPut(`/api/characters/${charId}/name`, { name: next });
      await reload();
      cancelName();
    } catch (e) {
      setNameError(e instanceof Error ? e.message : 'Fehler beim Speichern');
    }
  };

  // Vollständigen Charakter als JSON-Datei herunterladen. Der Client hält die
  // Daten ohnehin schon (FullData) — kein Server-Aufruf nötig. Das Format ist
  // dasselbe, das der Import auf der Verwaltungsseite wieder einliest.
  const exportChar = () => {
    const payload = { schema: 'helden-character', version: 1, exportedAt: new Date().toISOString(), name: info.name, data };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safe = info.name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
    a.download = `${safe || 'charakter'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <CharCtx.Provider value={{ charId, sheetId, groupId: info?.groupId ?? info?.companion?.groupId ?? null, familie: familieVon(info), isCompanion: !!info?.companion, data, stats, catalogs, update, moveItem, reload, rollCtx, requestCtx }}>
      <TableLayoutProvider widths={data.tableWidths ?? {}} save={setTableWidths}>
      <DisplayModeProvider mode={inspecting || viewAs ? 'inspect' : editing ? 'edit' : 'readonly'}>
      <div className="screen-only">
        {viewAsBar}
        {inspecting && (
          <div className="viewas-bar">
            <span className="viewas-tag">VERWALTUNG</span>
            <span className="muted">Einsicht — nur lesend, wie der Bogen für Besitzer/in aussieht.</span>
          </div>
        )}
        <div className="char-header" ref={charHeadRef}>
          {nameDraft === null ?
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              {/* Die Form steht als Etikett neben dem Namen (im Fluss, daher kein Überstand und keine höhere Kopfleiste). */}
              <div className="char-title-wrap">
                <h1>{info.name}</h1>
                {viewedForm && !viewedForm.isBase && (
                  <span className={`form-chip${viewedForm.active ? ' is-active' : ''}`} title={viewedForm.active ? 'Diese Form ist gerade im Spiel' : 'Diese Form ist nicht aktiv (nur Ansicht)'}>
                    {sheetLabel(viewedForm)}
                  </span>
                )}
              </div>
              {/* Im Ansehen-als-Modus UND in der Verwaltungs-Einsicht bewusst
                  ausgeblendet: beides ist rein lesend. */}
              {editing && (
                <button className="small" onClick={() => setNameDraft(info.name)} title="Namen ändern" aria-label="Namen ändern">
                  ✏️
                </button>
              )}
            </div>
          : <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <input
                className="char-title"
                autoFocus
                maxLength={60}
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void saveName();
                  if (e.key === 'Escape') cancelName();
                }}
              />
              <button className="small" onClick={() => void saveName()} title="Namen speichern (Enter)">
                ✓
              </button>
              <button className="small" onClick={cancelName} title="Abbrechen (Esc)">
                ✕
              </button>
              {nameError && <span className="error">{nameError}</span>}
            </div>
          }
          <span className="muted">
            {info.companion ?
              <CompanionOwnerLine
                companionId={charId}
                companion={info.companion}
                isGm={!!user.isGm && !viewAs && !inspecting}
                onChanged={() => void reload()}
              />
            : <>
                Spieler: {info.ownerName} · Gruppe:{' '}
                {info.groupId ? <Link to={`/gruppe/${info.groupId}`}>{info.groupName}</Link> : info.groupName}
              </>
            }
            {info.tempGroups.length > 0 && <> · Event: {info.tempGroups.map((g) => g.name).join(', ')}</>}
            {wikiZielTitel !== undefined && (
              <>
                {' · '}
                {wikiZielTitel != null ?
                  <Link className="wiki-link" to={`/wiki/${wikiSlugFuerName}`} title={wikiZielTitel}>
                    Wiki
                  </Link>
                : <Link
                    className="wiki-rotlink"
                    to={`/wiki/neu?titel=${encodeURIComponent(info.name)}&kategorie=${encodeURIComponent('Spielercharakter')}&charId=${charId}`}
                    title="Wiki-Seite anlegen"
                  >
                    Wiki
                  </Link>
                }
              </>
            )}
            {/* Der Bogen-Umschalter steht in der Meta-Zeile, damit die Kopfleiste nicht höher wird. */}
            {/* A companion has no further forms. */}
            {!info.companion && ((info.sheets?.length ?? 0) > 1 || (info.ownerUserId === user.id && !viewAs && !inspecting)) && (
              <>
                {' · '}
                <SheetSwitcher
                  info={info}
                  isOwner={info.ownerUserId === user.id}
                  readOnly={!!viewAs || inspecting}
                  onView={viewSheet}
                  onChanged={sheetsChanged}
                />
              </>
            )}
          </span>
          <span className="spacer" style={{ flex: 1 }} />
          <span className="savestate">{saveState}</span>
          {/* Im Ansehen-als-Modus UND in der Verwaltungs-Einsicht gibt es
              nichts zu bearbeiten — ein Bearbeiten-Knopf wäre dort eine Falle
              (die Verwaltung hat serverseitig ohnehin keine Schreibrechte).
              Reiter, die nur über Dialoge ändern, brauchen ihn nicht. */}
          {kannBearbeiten && (
            <button
              className={editing ? 'btn-action' : 'primary'}
              onClick={() => {
                // Beim Verlassen sofort sichern statt auf die Entprellung zu
                // warten: wer „Fertig" drückt, ist unter Umständen gleich weg.
                if (editing) void flush();
                merkeBearbeiten(!editing);
              }}
              title={
                editing ?
                  'Bearbeiten beenden — das Blatt ist danach wieder geschützt'
                : 'Werte auf Heldenbrief, Talente, Sprachen und eigenen Reitern bearbeiten. Alle anderen Reiter und die Seitenleiste gehen auch ohne das.'
              }
            >
              {editing ? '🔓 Fertig' : '🔒 Bearbeiten'}
            </button>
          )}
          {/* Eigene Figur: direkter Sprung in die Einstellungen dieses Charakters
              (Reiter, Kategorien, Sichtbarkeit, Farbwelt) — spart den Umweg über
              die Kopfleiste. Der Spielleiter hat zwar überall "edit"-Zugriff,
              aber die Einstellungen-Seite nur für die EIGENEN Charaktere. */}
          {!viewAs && access === 'edit' && info.ownerUserId === user.id && (
            <Link className="small" to={`/einstellungen?char=${charId}&from=${encodeURIComponent(activeKey)}&sheet=${sheetId}`} title="Einstellungen für diesen Charakter">
              Einstellungen
            </Link>
          )}
          <button className="small" onClick={() => setPrinting(true)} title="Alle Tabs drucken / als PDF speichern (je Tab eine Seite)">
            Drucken
          </button>
          <button className="small" onClick={exportChar} title="Charakter als JSON-Datei herunterladen">
            Export
          </button>
        </div>
        {/* Die Reiterleiste dient nur noch dem Umschalten. Umbenennen, Sortieren,
            Anlegen/Löschen und Sichtbarkeit sind auf die Einstellungen-Seite
            gewandert (Spieler); die Reihenfolge kommt weiterhin aus tabOrder. */}
        <div className="tabs" ref={tabsRef}>
          {order.map((key) => (
            <button key={key} className={key === shownKey ? 'active' : ''} onClick={() => selectTab(key)}>
              {tabName(key)}
            </button>
          ))}
        </div>
        {/* Ab hier zwei Spalten: der Reiterinhalt und die stets sichtbare
            Seitenleiste. Kopfzeile und Reiterleiste darüber bleiben volle
            Breite. Die Leiste klebt und lässt sich einklappen (holt so den
            Platz auf breiten Schirmen zurück); auf schmalen rutscht sie per
            CSS unter den Inhalt. */}
        <div className="char-body">
          <div className="char-main">
        {linkedHint && viewedForm && (
          <LinkedBanner
            info={info}
            form={viewedForm}
            hint={linkedHint}
            canManage={info.ownerUserId === user.id && !viewAs && !inspecting}
            onChanged={sheetsChanged}
          />
        )}
        {activeContentTab ? (
          <ContentTabView
            key={activeContentTab.id}
            basePath={`/api/characters/${charId}`}
            sheetId={sheetId}
            tab={activeContentTab}
            attributes={data.attributes}
            isFirst
            isLast
            showTabControls={false}
            speicher={sektionen}
          />
        ) : (
          builtinTab(shownKey)
        )}
          </div>
          <CharacterSidebar
            extra={
              !info.companion && (
                <SidebarCompanions ownerId={charId} companions={info.companions ?? []} canCreate={access === 'edit' && !viewAs && !inspecting} />
              )
            }
          />
        </div>
      </div>
      </DisplayModeProvider>

      {printing && (
        <DisplayModeProvider mode="print">
        <div className="print-root">
          {/* Die Seiten folgen der gewählten Reiter-Reihenfolge. */}
          {order.map((key) => {
            const dyn = tabByKey(key);
            if (dynTabId(key) !== null && !dyn) return null;
            return (
              <section key={key} className="print-page">
                <div className="print-page-head">
                  <span className="print-char">{info.name}</span>
                  <span className="print-tab">{tabName(key)}</span>
                </div>
                {dyn ? (
                  <ContentTabView
                    basePath={`/api/characters/${charId}`}
                    sheetId={sheetId}
                    tab={dyn}
                    attributes={data.attributes}
                    isFirst
                    isLast
                    speicher={sektionen}
                    showVisibility={false}
                    showTabControls={false}
                  />
                ) : (
                  builtinTab(key)
                )}
              </section>
            );
          })}
        </div>
        </DisplayModeProvider>
      )}
      </TableLayoutProvider>
    </CharCtx.Provider>
  );
}
