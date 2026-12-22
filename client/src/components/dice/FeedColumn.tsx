import { Fragment, forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { NX_PRAEFIX_HINWEIS, applyNameInsert, computeCompetitiveVerdict, computeCoopVerdict, findNameToken, hatNxPraefix, parseDiceExpression, parseRollFormula } from '@shared/dice';
import { normalizeName } from '@shared/formula';
import type { FeedEntry, PoolMode, ProbeRollPayload, RollVisibility } from '@shared/diceProtocol';
import { CHIME_STANDARD, type TonWahl, tonName } from '@shared/chimes';
import { useAuth } from '../../App';
import { apiGet, apiPost } from '../../api';
import { usePersistedState } from '../persist';
import { useHoverFlyout } from '../useHoverFlyout';
import CommandsDialog from './CommandsDialog';
import WuerfelgottDialog from './WuerfelgottDialog';
import { reportEasterEggFound } from '../../easterEggs';
import CompetitivePoolCard from './CompetitivePoolCard';
import CoopPoolCard from './CoopPoolCard';
import { useDicePanel } from './DicePanelProvider';
import FeedEntryView from './FeedEntryView';
import ModifierPicker from './ModifierPicker';
import GroupRequestCard from './GroupRequestCard';
import PendingRequestCard from './PendingRequestCard';
import { COOP, WETTSTREIT, WICHTIG } from './labels';
import { PROBE_KIND_LABEL, type RollableProbe } from './rollableProbes';
import SchicksalspunkteControl from './SchicksalspunkteControl';
import ShortcutsFlyout from './ShortcutsFlyout';
import VisibilityPicker from './VisibilityPicker';

// Extrahiert aus DicePanel.tsx (siehe dort für die Begründung): der
// Feed+Eingabe-Teil des Docks, jetzt eigenständig, damit ihn auch die virtuelle
// Tischplatte fest in ihre Spalte einbetten kann statt ihn floating zu
// duplizieren. Der Dock bleibt das schwebende Chrome (Kopfzeile, Ziehgriff,
// Ein-/Ausklappen) und rendert dies hier unverändert als seinen Körper — alle
// Klassen sind bewusst class-only (keine `.dice-dock …`-Verschachtelung in
// styles/*), also sieht das hier in beiden Hüllen identisch aus.

const MIN_SEARCH_LEN = 2;
const MAX_SUGGESTIONS = 30;
const HISTORY_SIZE = 5;

// Geheimes Easter Egg (Schwester-Ei zu Chaos-Modus/Kopfüber-Modus, App.tsx):
// "würfelgott" irgendwo in einer gesendeten Chat-Nachricht öffnet lokal ein
// Bild-Popup (WuerfelgottDialog) — nur bei der schreibenden Person, die
// Nachricht selbst geht normal raus, wird nicht abgefangen wie ein "/"-Befehl.
// Vorerst ABGESCHALTET, gleiche Begründung wie die anderen beiden Eier:
// reportEasterEggFound() ist noch ein Stub (siehe easterEggs.ts, TODO.md
// „Easter egg tracker"). Auf true stellen, sobald der Tracker steht.
const WUERFELGOTT_ENABLED = true;

type FeedChunk = { kind: 'single'; entry: FeedEntry } | { kind: 'group'; groupRollId: string; entries: FeedEntry[] };

function chunkFeed(entries: FeedEntry[]): FeedChunk[] {
  const chunks: FeedChunk[] = [];
  for (const entry of entries) {
    const gid = entry.groupRollId;
    const last = chunks[chunks.length - 1];
    if (gid && last?.kind === 'group' && last.groupRollId === gid) last.entries.push(entry);
    else if (gid) chunks.push({ kind: 'group', groupRollId: gid, entries: [entry] });
    else chunks.push({ kind: 'single', entry });
  }
  return chunks;
}

const ersterEintrag = (chunk: FeedChunk): FeedEntry => (chunk.kind === 'group' ? chunk.entries[0] : chunk.entry);

/** The real-life day of an entry, "03. März 2026" (the reader's own time zone). */
function feedTag(entry: FeedEntry): string {
  return new Date(entry.createdAt).toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });
}

function CoopVerdictLine({ entries }: { entries: FeedEntry[] }) {
  const rolls = entries
    .filter((e): e is FeedEntry & { kind: 'roll'; roll: ProbeRollPayload } => e.kind === 'roll' && e.roll.mode === 'probe')
    .map((e) => e.roll);
  if (rolls.length === 0) return null;
  const verdict = computeCoopVerdict(rolls);
  const text = verdict.provisional
    ? COOP.verdictProvisional
    : verdict.unrescuedFailures > 0
      ? COOP.verdictFailureRescueless
      : verdict.success
        ? COOP.verdictSuccess(verdict.rolledSum, verdict.targetSum)
        : COOP.verdictFailure(verdict.rolledSum, verdict.targetSum);
  return (
    <div className={`feed-coop-verdict${verdict.provisional ? ' feed-coop-verdict--provisional' : verdict.success ? ' feed-coop-verdict--success' : ' feed-coop-verdict--failure'}`}>
      {text}
    </div>
  );
}

// Gewinner-Zeile eines aufgelösten Wettstreits — Gegenstück zu CoopVerdictLine,
// aber kein Pool-Ergebnis: computeCompetitiveVerdict rankt die Teilnehmer statt
// ihre Summen zu poolen, `id` ist hier der Feed-Eintrag selbst (eindeutig genug,
// um den Gewinner-Namen zurückzufinden, ohne charId extra durchzureichen).
function CompetitiveVerdictLine({ entries }: { entries: FeedEntry[] }) {
  const rollEntries = entries.filter((e): e is FeedEntry & { kind: 'roll'; roll: ProbeRollPayload } => e.kind === 'roll' && e.roll.mode === 'probe');
  if (rollEntries.length === 0) return null;
  const verdict = computeCompetitiveVerdict(rollEntries.map((e) => ({ ...e.roll, id: e.id })));
  if (verdict.provisional) {
    return <div className="feed-coop-verdict feed-coop-verdict--provisional">{WETTSTREIT.verdictProvisional}</div>;
  }
  const winnerNames = rollEntries.filter((e) => verdict.winnerIds.includes(e.id)).map((e) => e.authorName);
  const text = winnerNames.length > 1 ? WETTSTREIT.tie(winnerNames.join(', ')) : WETTSTREIT.winner(winnerNames[0] ?? '');
  return <div className="feed-coop-verdict feed-coop-verdict--success">{text}</div>;
}

// Summenzeile für einen früher per "Nx" wiederholten Wurf — das Präfix gibt es
// nicht mehr, ältere Einträge im Verlauf tragen diese Gruppierung aber noch.
// Dieselbe optische Rolle wie CoopVerdictLine. Ein freier
// Ausdruck hat kein Ziel, gegen das man gewinnen könnte, nur eine Summe über
// alle Wiederholungen; eine wiederholte Probe dagegen hat pro Wurf ein eigenes
// Erfolg/Fehlschlag, also zählt die Zeile die stattdessen — unabhängig
// voneinander bewertet, nicht gepoolt wie bei einer Kooperationsprobe.
function RepeatTotalLine({ entries }: { entries: FeedEntry[] }) {
  const rollEntries = entries.filter((e): e is FeedEntry & { kind: 'roll' } => e.kind === 'roll');
  if (rollEntries.length === 0) return null;
  const first = rollEntries[0].roll;
  if (first.mode === 'expr') {
    const total = rollEntries.reduce((sum, e) => sum + (e.roll as { adjustedSum: number }).adjustedSum, 0);
    return <div className="feed-coop-verdict">{rollEntries.length}× gewürfelt — Summe: {total}</div>;
  }
  const rolls = rollEntries.map((e) => e.roll).filter((r): r is ProbeRollPayload => r.mode === 'probe');
  if (rolls.some((r) => !r.resolved)) return <div className="feed-coop-verdict feed-coop-verdict--provisional">{COOP.verdictProvisional}</div>;
  const successes = rolls.filter((r) => r.success).length;
  return (
    <div className="feed-coop-verdict">
      {rolls.length}× gewürfelt — {successes} von {rolls.length} bestanden
    </div>
  );
}

function splitInlineTitle(rest: string): { expr: string; label: string } {
  const hashIdx = rest.indexOf('#');
  if (hashIdx === -1) return { expr: rest, label: '' };
  return { expr: rest.slice(0, hashIdx).trim(), label: rest.slice(hashIdx + 1).trim() };
}

export interface FeedColumnHandle {
  /** An den Bogenanfang scrollen — für Anlässe außerhalb dieser Komponente (Dock-Größenänderung). */
  scrollToBottom: () => void;
}

const FeedColumn = forwardRef<FeedColumnHandle>(function FeedColumn(_props, ref) {
  const {
    groupId,
    charId,
    myGroups,
    feed,
    hasMore,
    loadingMore,
    pendingRequests,
    groupRequests,
    coopPools,
    presenceNotes,
    ton,
    setTon,
    tonZuletzt,
    sendChat,
    rollExpr,
    rollWichtig,
    rollProbe,
    proposeCoopPool,
    refreshRooms,
    loadMore,
    modifier,
    setModifier,
    diceCode,
    setDiceCode,
    serverError,
  } = useDicePanel();
  const { user } = useAuth();
  const activeRoom = myGroups.find((g) => g.id === groupId);
  const [draft, setDraft] = useState('');
  const [visibility, setVisibility] = usePersistedState<RollVisibility>('dice:visibility', 'public');
  const [visibilityTarget, setVisibilityTarget] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [wuerfelgottOpen, setWuerfelgottOpen] = useState(false);
  // The note that „/i" overrides the visibility picker is shown exactly once
  // per device. On every roll it would be noise.
  const [wichtigHinweisGesehen, setWichtigHinweisGesehen] = usePersistedState<boolean>('dice:i-hinweis', false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const historyIndexRef = useRef(-1);
  const draftBeforeHistoryRef = useRef('');
  const pushHistory = (text: string) => {
    setHistory((h) => [...h, text].slice(-HISTORY_SIZE));
    historyIndexRef.current = -1;
  };

  const [probes, setProbes] = useState<RollableProbe[] | null>(null);
  const [favoriteProbes, setFavoriteProbes] = useState<RollableProbe[]>([]);
  const [highlight, setHighlight] = useState(0);
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  const activeSuggestRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Cursor-Position im Eingabefeld: die Vorschläge gelten dem Wort VOR dem
  // Cursor, nicht dem Ende des Textes (siehe findNameToken). `pendingCaretRef`
  // setzt den Cursor nach einem Einfügen, sobald der neue Text im Feld steht.
  const [caret, setCaret] = useState(0);
  const pendingCaretRef = useRef<number | null>(null);
  // Unterhalb einer bestimmten Eingabezeilen-Breite (siehe die @container-
  // Regel bei .dice-dock-tools in styles/*) passen Kurzbefehle/Sichtbarkeit/
  // Modifikator/Schicksalspunkte nicht mehr bequem neben das Eingabefeld —
  // besonders mit dem zusätzlichen Klee-Knopf eines Spielers. Ab dann klappt
  // dieselbe Werkzeuggruppe hinter EINEM Knopf auf, zweiachsig als Raster
  // statt einer weiteren Reihe einzelner Knöpfe.
  const toolsFlyout = useHoverFlyout<HTMLDivElement>();

  useImperativeHandle(ref, () => ({
    scrollToBottom: () => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    },
  }));

  const rollMatch = /^\/(?:r|roll)\s+(.*)$/i.exec(draft);
  const koopMatch = /^\/(?:koop|coop)\s+(.*)$/i.exec(draft);
  const wettstreitMatch = /^\/(?:wettstreit|contest)\s+(.*)$/i.exec(draft);
  // Beide Pool-Befehle teilen sich dieselbe Vorschlagsliste/-logik unten —
  // `poolMode` ist nur, WELCHES Verdikt am Ende berechnet wird (roll.coop.start).
  const poolMode: PoolMode | null = koopMatch ? 'coop' : wettstreitMatch ? 'competitive' : null;
  const poolMatch = koopMatch ?? wettstreitMatch;
  // „/r": das Wort vor dem Cursor wird vorgeschlagen, auch mitten in einer
  // Formel ("/r 1w20+Ath"). Ein allein stehender Name ("/r Athl") ist eine Probe
  // für sich und wird, wie bisher, direkt gewürfelt; sonst wird er eingefügt.
  // Ein führendes "Nx" gilt genauso für eine benannte Probe ("2xAthletik") wie
  // für einen freien Ausdruck: findNameToken überspringt es, sonst würde "2x"
  // selbst als Teil des gesuchten Namens versucht. Koop/Wettstreit suchen weiter
  // mit dem ganzen Text und wählen direkt.
  const nameToken = poolMode === null && rollMatch ? findNameToken(draft, Math.min(caret, draft.length)) : null;
  const searchText = poolMatch ? poolMatch[1].trim() : (nameToken?.query.trim() ?? '');
  const suggestCharId = poolMode !== null ? (charId ?? activeRoom?.anyCharId ?? null) : charId;
  const showSuggestions =
    !suggestDismissed &&
    suggestCharId !== null &&
    searchText.length >= MIN_SEARCH_LEN &&
    (poolMode !== null || nameToken !== null);

  // Neu geladen jedes Mal, wenn die Vorschlagsliste aufklappt (nicht bei jedem
  // Tastendruck — showSuggestions kippt nur beim Unter-/Überschreiten von
  // MIN_SEARCH_LEN) statt einmalig pro Charakter zwischengespeichert: sonst
  // zeigt der Chat nach dem Entfernen einer Waffe (oder Talent/Fähigkeit)
  // weiter den alten Stand an, und ein Klick darauf endet nur in einer
  // Fehlermeldung, weil die Probe serverseitig längst nicht mehr existiert.
  useEffect(() => {
    if (!showSuggestions || suggestCharId === null) return;
    let aktuell = true;
    setProbes(null);
    apiGet<RollableProbe[]>(`/api/characters/${suggestCharId}/probes`)
      .then((list) => aktuell && setProbes(list))
      .catch(() => aktuell && setProbes([]));
    return () => {
      aktuell = false;
    };
  }, [showSuggestions, suggestCharId]);

  // Würfel-Favoriten (📌 in Talente.tsx/AbilityTable.tsx) fürs 🎲-Flyout —
  // unabhängig von den Tipp-Vorschlägen oben, lädt daher gleich beim
  // Charakterwechsel statt erst beim Tippen.
  useEffect(() => {
    if (charId === null) {
      setFavoriteProbes([]);
      return;
    }
    let aktuell = true;
    apiGet<RollableProbe[]>(`/api/characters/${charId}/dice-favorites`)
      .then((list) => aktuell && setFavoriteProbes(list))
      .catch(() => aktuell && setFavoriteProbes([]));
    return () => {
      aktuell = false;
    };
  }, [charId]);

  const q = normalizeName(searchText);
  // Ein Attributs-Kürzel ("FF") zählt als Name wie das ausgeschriebene Wort.
  const nameOf = (p: RollableProbe): string => normalizeName(p.label);
  const codeOf = (p: RollableProbe): string | null => (p.source.kind === 'attribute' ? p.source.attr : null);
  const isExact = (p: RollableProbe): boolean => nameOf(p) === q || codeOf(p) === q;
  // Genau getroffene zuerst, dann solche, die mit dem Getippten beginnen: so ist
  // der vorausgewählte Eintrag der, den man meint, wenn man "FF" oder
  // "Athletik" ganz ausgeschrieben hat.
  const rank = (p: RollableProbe): number => (isExact(p) ? 0 : nameOf(p).startsWith(q) ? 1 : 2);
  const matches =
    showSuggestions && probes
      ? probes
          .filter((p) => poolMode === null || p.kind === 'attribute' || p.kind === 'talent' || p.kind === 'sprache')
          .filter((p) => nameOf(p).includes(q) || codeOf(p) === q)
          .map((p, i) => ({ p, i }))
          .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
          .map(({ p }) => p)
          .slice(0, MAX_SUGGESTIONS)
      : [];
  // Das Wort ist schon genau ein Name: nichts mehr einzufügen, Enter schickt ab.
  const typedWordIsName = nameToken !== null && matches.some(isExact);
  const activeHighlight = Math.min(highlight, Math.max(matches.length - 1, 0));

  useEffect(() => {
    activeSuggestRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeHighlight]);

  // Setzt den Cursor, nachdem insertName den neuen Text ins Feld gebracht hat.
  useLayoutEffect(() => {
    const pos = pendingCaretRef.current;
    if (pos === null) return;
    pendingCaretRef.current = null;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(pos, pos);
  }, [draft]);

  // Fügt den gewählten Namen anstelle des getippten Wortes ein (mit
  // Anführungszeichen, wo er welche braucht) — würfelt NICHT. Die Liste bleibt
  // danach zu, bis weitergetippt wird.
  const insertName = (p: RollableProbe) => {
    if (!nameToken) return;
    const { text, caret: pos } = applyNameInsert(draft, nameToken, p.label);
    pendingCaretRef.current = pos;
    setDraft(text);
    setCaret(pos);
    setError('');
    setHighlight(0);
    setSuggestDismissed(true);
  };

  const pickProbe = (p: RollableProbe) => {
    if (groupId === null) return;
    if (poolMode === null && charId === null) return;
    setError('');
    setDraft('');
    setSuggestDismissed(false);
    if (poolMode !== null) proposeCoopPool(groupId, p.source, poolMode);
    else if (charId !== null) rollProbe(groupId, charId, p.source, visibility);
  };

  useEffect(() => {
    setVisibilityTarget(null);
  }, [groupId]);

  useEffect(() => {
    const last = feed.length > 0 ? feed[feed.length - 1].id : null;
    const marker = `${last ?? ''}|${pendingRequests.map((r) => r.id).join(',')}|${groupRequests.map((r) => r.id).join(',')}|${coopPools.map((p) => p.id).join(',')}|${presenceNotes.map((p) => p.key).join(',')}`;
    if (marker !== lastIdRef.current) {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
    lastIdRef.current = marker;
  }, [feed, pendingRequests, groupRequests, coopPools, presenceNotes]);

  const send = () => {
    const text = draft.trim();
    if (!text || groupId === null) return;
    // Nur der Trigger, kein "/"-Befehl: fängt die Nachricht nicht ab, die geht
    // unten normal raus. `includes` statt Wortgrenze — soll auch mitten im
    // Satz greifen ("würfelgott sei mit dir").
    if (WUERFELGOTT_ENABLED && text.toLowerCase().includes('würfelgott')) {
      setWuerfelgottOpen(true);
      reportEasterEggFound('wuerfelgott');
    }
    // Fünftes Easter Egg: ein "/"-Befehl wie /mute, /master usw., aber nicht
    // in /commands gelistet — wer nach dem Lesen der Liste rät, ob es noch
    // einen ungelisteten gibt, wird hier fündig. Anders als die anderen vier
    // ist dieses Ei ABSICHTLICH öffentlich und dauerhaft: die laufende
    // Nummer kommt vom Server (routes.ts zählt JEDE Nutzung, siehe dort) und
    // landet als normale, für die ganze Gruppe sichtbare Chat-Zeile — kein
    // *_ENABLED-Schalter nötig, das hängt nicht am noch fehlenden Tracker.
    if (/^\/easteregg$/i.test(text)) {
      setDraft('');
      setError('');
      setInfo('');
      apiPost<{ nummer: number | null }>('/api/easter-eggs/easteregg')
        .then(({ nummer }) => {
          // null: Admin-Konto, zählt absichtlich nicht mit (Code-Zugriff
          // wäre kein echter Fund) — server/src/routes.ts. Keine Chat-Zeile,
          // kein Zähler-Verbrauch, nur ein leiser Hinweis nur für sie selbst.
          if (nummer === null) {
            setInfo('Als Admin zählt das nicht als Fund. Dein Versuch bleibt unter uns.');
            return;
          }
          sendChat(`${user.displayName} hat Ei Nr. ${nummer} gefunden`, visibility, visibilityTarget ?? undefined);
          reportEasterEggFound('easteregg');
        })
        .catch(() => {
          setError('Das Ei wollte sich gerade nicht einlösen lassen — versuch es nochmal.');
        });
      return;
    }
    if (/^-{3,}$/.test(text) || /^\/line$/i.test(text)) {
      sendChat('---');
      setError('');
      setInfo('');
      setDraft('');
      return;
    }
    if (/^\/commands$/i.test(text)) {
      setCommandsOpen(true);
      setError('');
      setInfo('');
      setDraft('');
      return;
    }
    const dicecode = /^\/dicecode(?:\s+(\S+))?$/i.exec(text);
    if (dicecode) {
      const arg = dicecode[1]?.toLowerCase();
      if (arg === undefined) {
        setInfo(`Aktuelle Würfel-Schreibweise: „${diceCode}" (z. B. 2${diceCode}6).`);
      } else if (arg === 'w' || arg === 'd') {
        setDiceCode(arg);
        setInfo(`Würfel-Schreibweise auf „${arg}" gesetzt (z. B. 2${arg}6).`);
      } else {
        setError(`„/dicecode" erwartet „w" oder „d", nicht „${dicecode[1]}".`);
        setInfo('');
        setDraft('');
        return;
      }
      setError('');
      setDraft('');
      return;
    }
    if (/^\/mute$/i.test(text)) {
      const zurueck: TonWahl = tonZuletzt === 'aus' ? CHIME_STANDARD : tonZuletzt;
      const neu: TonWahl = ton === 'aus' ? zurueck : 'aus';
      setTon(neu);
      setInfo(
        neu === 'aus'
          ? 'Benachrichtigungston aus. Der Chat-Reiter blinkt weiterhin.'
          : `Benachrichtigungston an: „${tonName(neu)}".`,
      );
      setError('');
      setDraft('');
      return;
    }
    if (/^\/master$/i.test(text) || /^\/wild$/i.test(text)) {
      const table = /^\/master$/i.test(text) ? 'master' : 'wild';
      rollExpr(table === 'master' ? '1w6' : '1w6+1w20', visibility, '', table, visibilityTarget ?? undefined);
      pushHistory(text);
      setError('');
      setInfo('');
      setDraft('');
      return;
    }
    const koop = /^\/(?:koop|coop)(?:\s+(.*))?$/i.exec(text);
    const wettstreit = /^\/(?:wettstreit|contest)(?:\s+(.*))?$/i.exec(text);
    if (koop || wettstreit) {
      const m = (koop ?? wettstreit) as RegExpExecArray;
      setError(`„${m[1] ?? ''}" — noch keine Probe aus den Vorschlägen ausgewählt.`);
      return;
    }
    // „/i <Ausdruck>" (bzw. „/important"): wie „/r", aber der Wurf wird am
    // ganzen Tisch angesagt — Fanfare, Verdunklung, fallende Würfel, und erst
    // danach der Eintrag im Chat. Steht VOR dem „/r"-Zweig, weil „erster Treffer
    // gewinnt" der dokumentierte Vertrag dieser Funktion ist und ein Leser
    // Würfelbefehle hier beieinander erwartet.
    //
    // Die Prüfung auf isGm erspart nur den Weg zum Server; verbindlich ist die
    // dortige (siehe ws.ts). Bewusst KEIN stiller Rückfall auf „/r": das würfe
    // etwas, das niemand angefordert hat.
    const wichtig = /^\/(?:i|important)\s+(.+)$/i.exec(text);
    if (wichtig) {
      if (!user.isGm) {
        setError(WICHTIG.nurSl);
        return;
      }
      const { expr, label } = splitInlineTitle(wichtig[1]);
      if (!parseDiceExpression(expr)) {
        setError(WICHTIG.keinAusdruck(wichtig[1]));
        return;
      }
      rollWichtig(expr, label);
      pushHistory(text);
      setError('');
      setInfo(wichtigHinweisGesehen ? '' : WICHTIG.hinweisSichtbarkeit);
      setWichtigHinweisGesehen(true);
      setDraft('');
      return;
    }
    const roll = /^\/(?:r|roll)\s+(.+)$/i.exec(text);
    if (roll) {
      const { expr, label } = splitInlineTitle(roll[1]);
      if (hatNxPraefix(expr)) {
        setError(NX_PRAEFIX_HINWEIS);
        return;
      }
      if (!parseRollFormula(expr)) {
        setError(
          charId !== null
            ? `„${roll[1]}" ist weder ein gültiger Würfelausdruck (z. B. 2w6+5) noch eine Formel aus Probe-Namen (z. B. Athletik+FF) — weitertippen für Vorschläge.`
            : `„${roll[1]}" ist kein gültiger Würfelausdruck (z. B. 2w6+5).`,
        );
        return;
      }
      // Das führende "Nx" bleibt im Ausdruck erhalten — der Server wiederholt
      // den Wurf selbst (siehe roll.expr in ws.ts), diese Prüfung hier ist nur
      // die Syntax-Vorschau.
      rollExpr(expr, visibility, label, undefined, visibilityTarget ?? undefined);
      pushHistory(text);
    } else {
      sendChat(text, visibility, visibilityTarget ?? undefined);
      pushHistory(text);
    }
    setError('');
    setInfo('');
    setDraft('');
  };

  // Einmal aufgebaut, zweimal verwendet (siehe .dice-dock-tools/-compact unten):
  // dieselben vier Steuerelemente, einmal als Inline-Reihe, einmal als Inhalt
  // des zweiachsigen Flyouts — welche Fassung sichtbar ist, entscheidet allein
  // die @container-Regel, nicht React. Eine unsichtbare zweite Instanz ist
  // unschädlich, jede Steuerung bringt ihr eigenes Auf-/Zuklapp-Verhalten mit.
  const tools = (
    <>
      <ShortcutsFlyout
        raw={activeRoom?.myDiceShortcuts ?? ''}
        charId={charId}
        editHref={charId != null ? `/einstellungen?char=${charId}#wuerfel` : user.isGm ? '/einstellungen#wuerfel-sl' : undefined}
        onOpen={() => {
          refreshRooms();
          if (charId !== null) {
            apiGet<RollableProbe[]>(`/api/characters/${charId}/dice-favorites`)
              .then(setFavoriteProbes)
              .catch(() => {});
          }
        }}
        onPick={(label, expression) => {
          if (groupId === null) return;
          setError('');
          rollExpr(expression, visibility, label, undefined, visibilityTarget ?? undefined);
        }}
        favorites={favoriteProbes}
        onPickFavorite={(source) => {
          if (groupId === null || charId === null) return;
          setError('');
          rollProbe(groupId, charId, source, 'public');
        }}
      />
      <VisibilityPicker
        value={visibility}
        targetUserId={visibilityTarget}
        onChange={(v, targetUserId) => {
          setVisibility(v);
          setVisibilityTarget(v === 'gm_player' ? (targetUserId ?? null) : null);
        }}
      />
      <ModifierPicker value={modifier} onChange={setModifier} />
      {charId !== null && (
        <SchicksalspunkteControl aktuell={activeRoom?.schicksalspunkteAktuell ?? 0} max={activeRoom?.schicksalspunkteMax ?? 0} />
      )}
    </>
  );

  return (
    <>
      <div className="dice-dock-feed" ref={scrollRef}>
        {groupId === null ? (
          <p className="muted dice-dock-empty">
            {myGroups.length === 0 ? 'Noch in keiner Gruppe.' : 'Wähle oben einen Chatraum.'}
          </p>
        ) : (
          <>
            {hasMore && (
              <button className="small dice-dock-more" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Lädt…' : 'Ältere Nachrichten laden'}
              </button>
            )}
            {feed.length === 0 && <p className="muted dice-dock-empty">Noch nichts los hier.</p>}
            {chunkFeed(feed).map((chunk, i, chunks) => {
              // A day line above the first entry of each day, also above the oldest one loaded.
              const tag = feedTag(ersterEintrag(chunk));
              const neuerTag = i === 0 || feedTag(ersterEintrag(chunks[i - 1])) !== tag;
              return (
                <Fragment key={chunk.kind === 'group' ? `group-${chunk.groupRollId}` : chunk.entry.id}>
                  {neuerTag && (
                    <div className="feed-tag" role="separator" aria-label={tag}>
                      {tag}
                    </div>
                  )}
                  {chunk.kind === 'group' ? (
                    <div className="feed-group-block">
                      {chunk.entries[0]?.coop === true && <CoopVerdictLine entries={chunk.entries} />}
                      {chunk.entries[0]?.competitive === true && <CompetitiveVerdictLine entries={chunk.entries} />}
                      {chunk.entries[0]?.repeat === true && <RepeatTotalLine entries={chunk.entries} />}
                      {chunk.entries.map((entry) => (
                        <FeedEntryView key={entry.id} entry={entry} grouped />
                      ))}
                    </div>
                  ) : (
                    <FeedEntryView entry={chunk.entry} />
                  )}
                </Fragment>
              );
            })}
            {groupRequests.map((r) => (
              <GroupRequestCard key={r.id} request={r} />
            ))}
            {coopPools.map((p) =>
              p.mode === 'competitive' ? (
                <CompetitivePoolCard key={p.id} request={p} />
              ) : (
                <CoopPoolCard key={p.id} request={p} />
              ),
            )}
            {pendingRequests.map((r) => (
              <PendingRequestCard key={r.id} request={r} />
            ))}
            {presenceNotes.map((p) => (
              <p className="muted dice-presence-note" key={p.key}>
                {p.text}
              </p>
            ))}
          </>
        )}
      </div>
      {(error || serverError) && <p className="dice-dock-error">{error || serverError}</p>}
      {!error && !serverError && info && <p className="dice-dock-info">{info}</p>}
      <div className="dice-dock-input">
        {showSuggestions && (
          // onMouseDown: das Eingabefeld behält den Fokus, ein Klick (oder das "+")
          // fügt ein bzw. würfelt, ohne dass der Cursor verloren geht.
          <div className="dice-suggest" role="listbox" onMouseDown={(e) => e.preventDefault()}>
            {!probes ? (
              <p className="dice-flyout-empty muted">Lädt…</p>
            ) : matches.length === 0 ? (
              <p className="dice-flyout-empty muted">Nichts gefunden.</p>
            ) : (
              <>
                {matches.map((p, i) => (
                  <div
                    key={`${p.kind}-${p.label}`}
                    ref={i === activeHighlight ? activeSuggestRef : null}
                    className={`dice-flyout-item${i === activeHighlight ? ' active' : ''}`}
                    role="option"
                    aria-selected={i === activeHighlight}
                    onMouseEnter={() => setHighlight(i)}
                    // Ein allein stehender Name wird, wie bisher, gewürfelt; in einer
                    // Formel gibt es nichts direkt zu würfeln, dort fügt der Klick ein.
                    onClick={() => (nameToken && !nameToken.lone ? insertName(p) : pickProbe(p))}
                  >
                    <span className="dice-shortcut-label">{p.label}</span>
                    <span className="muted dice-shortcut-expr">
                      {PROBE_KIND_LABEL[p.kind]} · {p.probeZahl}
                    </span>
                    {nameToken && (
                      <button
                        type="button"
                        className="dice-suggest-insert"
                        title="In die Formel einfügen"
                        aria-label={`${p.label} in die Formel einfügen`}
                        onClick={(e) => {
                          e.stopPropagation();
                          insertName(p);
                        }}
                      >
                        +
                      </button>
                    )}
                  </div>
                ))}
                {nameToken && (
                  <p className="dice-suggest-hint muted">
                    {nameToken.lone ? 'Enter würfelt · Shift+Enter oder Tab fügt ein' : 'Enter, Shift+Enter oder Tab fügt ein'}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        <div className="dice-dock-tools--inline">{tools}</div>
        <div className="dice-dock-tools-compact" ref={toolsFlyout.wrapRef}>
          <button
            type="button"
            className="dice-icon-btn"
            title="Werkzeuge"
            aria-haspopup="true"
            aria-expanded={toolsFlyout.open}
            onClick={() => (toolsFlyout.open ? toolsFlyout.closeNow() : toolsFlyout.openNow())}
          >
            ⋯
          </button>
          {toolsFlyout.open && (
            <div className="dice-dock-tools-flyout" role="menu">
              {tools}
            </div>
          )}
        </div>
        <input
          ref={inputRef}
          value={draft}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
          onChange={(e) => {
            const v = e.target.value;
            setDraft(v);
            setCaret(e.target.selectionStart ?? v.length);
            setSuggestDismissed(false);
            setHighlight(0);
            historyIndexRef.current = -1;
            // Ein alter Fehler-/Info-Hinweis bezieht sich auf den vorigen Text —
            // beim Leeren des Eingabefelds war er sonst weiter sichtbar.
            if (v === '') {
              setError('');
              setInfo('');
            }
          }}
          onKeyDown={(e) => {
            if (showSuggestions && matches.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlight((h) => Math.min(h + 1, matches.length - 1));
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlight((h) => Math.max(h - 1, 0));
                return;
              }
              // Einfügen statt würfeln: Shift+Enter und Tab, nur bei "/r" (Koop/Wettstreit
              // wählen direkt). Enter würfelt einen allein stehenden Namen wie
              // bisher; in einer Formel fügt es ein, solange das getippte Wort noch
              // kein ganzer Name ist, sonst schickt es die Formel ab.
              if (nameToken && ((e.key === 'Enter' && e.shiftKey) || e.key === 'Tab')) {
                e.preventDefault();
                insertName(matches[activeHighlight]);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                if (nameToken && !nameToken.lone) {
                  if (!typedWordIsName) {
                    e.preventDefault();
                    insertName(matches[activeHighlight]);
                    return;
                  }
                } else {
                  e.preventDefault();
                  pickProbe(matches[activeHighlight]);
                  return;
                }
              }
            }
            if (e.key === 'ArrowUp' && history.length > 0 && (draft === '' || historyIndexRef.current !== -1)) {
              e.preventDefault();
              if (historyIndexRef.current === -1) draftBeforeHistoryRef.current = draft;
              historyIndexRef.current = historyIndexRef.current === -1 ? history.length - 1 : Math.max(historyIndexRef.current - 1, 0);
              setDraft(history[historyIndexRef.current]);
              return;
            }
            if (e.key === 'ArrowDown' && historyIndexRef.current !== -1) {
              e.preventDefault();
              if (historyIndexRef.current < history.length - 1) {
                historyIndexRef.current += 1;
                setDraft(history[historyIndexRef.current]);
              } else {
                historyIndexRef.current = -1;
                setDraft(draftBeforeHistoryRef.current);
              }
              return;
            }
            if (e.key === 'Escape' && showSuggestions) {
              e.preventDefault();
              setSuggestDismissed(true);
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          disabled={groupId === null}
          placeholder="/commands für Befehle"
        />
        <button className="small" onClick={send} disabled={!draft.trim() || groupId === null}>
          Senden
        </button>
      </div>
      <CommandsDialog open={commandsOpen} onClose={() => setCommandsOpen(false)} />
      <WuerfelgottDialog open={wuerfelgottOpen} onClose={() => setWuerfelgottOpen(false)} />
    </>
  );
});

export default FeedColumn;
