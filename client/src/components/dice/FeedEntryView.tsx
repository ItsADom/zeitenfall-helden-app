import { useState } from 'react';
import { munitionsZusatzText } from '@shared/items';
import type { DieConfirmation, PendingConfirmation, TripleEvent } from '@shared/dice';
import { detectTripleEvent, diceSidesForExpression } from '@shared/dice';
import { formulaToText, type FormulaNode } from '@shared/formula';
import type { EnergieKosten, FeedEntry, RollFeedEntry, RollVisibility } from '@shared/diceProtocol';
import { MAX_KOSTEN } from '@shared/kosten';
import { useAuth } from '../../App';
import { useDicePanel } from './DicePanelProvider';
import Die from './Die';
// Sämtliche Wortlaute stehen in labels.ts — hier wird nur ausgewählt, welcher.
import { CONFIRM, KOSTEN, OUTCOME, PART, PENDING, TRIPLE, VERBRAUCH, VISIBILITY } from './labels';

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

// Probe-Notation (immer W20) UND ein echter, ggf. gemischter Ausdrucksbaum —
// beide laufen hier über denselben Pretty-Printer. `code` ist reine
// Anzeige-Vorliebe (`/dicecode`, siehe DicePanelProvider) — „w" und „d" bleiben
// als EINGABE immer beide gültig, das hier bestimmt nur, was ausgegeben wird.
function exprText(e: FormulaNode, code: 'w' | 'd'): string {
  return formulaToText(e, code);
}

// „Verborgen" bzw. „SL + Spieler" sichtbar markieren — wer den Eintrag sieht,
// soll wissen, dass die anderen ihn NICHT sehen.
function VisibilityTag({ visibility }: { visibility: RollVisibility }) {
  if (visibility === 'public') return null;
  return <span className="feed-vis-tag">{visibility === 'hidden' ? VISIBILITY.hidden : VISIBILITY.gmPlayer}</span>;
}

// Nie unauffällig lassen, welcher Wurf von der Spielleitung ausgelöst wurde,
// nicht von der Person selbst — siehe roll.pending.force in ws.ts.
function ForcedTag() {
  return (
    <span className="feed-forced-tag" title="Die Spielleitung hat diesen Wurf ausgelöst, ohne auf die Person zu warten">
      🎯 erzwungen
    </span>
  );
}

// Bestätigungswürfe: je natürlicher 20/1 ein eigener Wurf, dieselbe ≥10-
// Schwelle für beide, nur gegensätzlich gedeutet — bei der 20 heißt ≥10
// „bestätigt" (Patzer), bei der 1 heißt ≥10 „bestätigt" (krit. Erfolg). Der
// Bestätigungswert wirkt immer auf die Summe (20 addiert, 1 zieht ab),
// unabhängig davon, ob er bestätigt. Siehe shared/src/dice.ts.
function Confirmations({ confirmations }: { confirmations: DieConfirmation[] }) {
  if (confirmations.length === 0) return null;
  return (
    <div className="feed-confirms">
      {confirmations.map((c, i) => (
        <span key={i} className={`feed-confirm${c.cancelled ? ' feed-confirm--cancelled' : ''}`}>
          {c.skipped ? (
            <>
              {c.trigger} → <em>{CONFIRM.skipped}</em>
            </>
          ) : c.trigger === 20 ? (
            <>
              20 → <strong>{c.value}</strong>{' '}
              {/* Aufgehoben heißt: kein Patzer/kein Krit — der Wert wirkt trotzdem. */}
              {c.confirmed
                ? c.cancelled
                  ? CONFIRM.cancelledConfirmed
                  : CONFIRM.confirmed
                : `${CONFIRM.unconfirmed(c.value as number)}${c.cancelled ? ` ${CONFIRM.cancelled}` : ''}`}
            </>
          ) : (
            <>
              1 → <strong>{c.value}</strong>{' '}
              {c.confirmed
                ? c.cancelled
                  ? CONFIRM.cancelledConfirmedOne(c.value as number)
                  : CONFIRM.confirmedOne(c.value as number)
                : `${CONFIRM.unconfirmedOne(c.value as number)}${c.cancelled ? ` ${CONFIRM.cancelled}` : ''}`}
            </>
          )}
        </span>
      ))}
    </div>
  );
}

// Offene Bestätigungen, nur beim Werfer selbst. Bei genau EINEM ausstehenden
// Würfel ein eigener Knopf wie bisher; bei 2+ (mehrere Patzer/Krits in einer
// Probe) EIN gemeinsames Knopfpaar für alle — alles-oder-nichts per Design,
// kein Mischen aus Bestätigen und Ohne. „Ohne" ist für Würfe, die gar keine
// Patzer kennen (Glückswurf, Zufallstabelle): der Auslöser wird wirkungslos
// abgehakt.
function PendingConfirmations({ entryId, pending, mine }: { entryId: number; pending: PendingConfirmation[]; mine: boolean }) {
  const { confirmDie, diceCode } = useDicePanel();
  if (pending.length === 0) return null;
  if (!mine) {
    return <div className="feed-pending muted">{PENDING.waiting(pending.length)}</div>;
  }
  if (pending.length > 1) {
    return (
      <div className="feed-pending">
        <span className="feed-pending-row">
          {pending.map((p) => (
            <Die key={p.dieIndex} value={p.trigger} sides={20} code={diceCode} />
          ))}
          <button className="small" onClick={() => pending.forEach((p) => confirmDie(entryId, p.dieIndex))}>
            {PENDING.rollAll}
          </button>
          <button
            className="small feed-pending-skip"
            title={PENDING.skipAllHint}
            onClick={() => pending.forEach((p) => confirmDie(entryId, p.dieIndex, true))}
          >
            {PENDING.skipAll}
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="feed-pending">
      {pending.map((p) => (
        <span key={p.dieIndex} className="feed-pending-row">
          <Die value={p.trigger} sides={20} code={diceCode} />
          <button className="small" onClick={() => confirmDie(entryId, p.dieIndex)}>
            {PENDING.roll}
          </button>
          <button className="small feed-pending-skip" title={PENDING.skipHint} onClick={() => confirmDie(entryId, p.dieIndex, true)}>
            {PENDING.skip}
          </button>
        </span>
      ))}
    </div>
  );
}

// Drei gleiche Würfel (1/13/20, siehe detectTripleEvent) — rein kosmetisch,
// eigene Zeile statt Randfarbe, damit der Erfolg/Fehlschlag-Rand des Wurfs
// dabei ablesbar bleibt.
function TripleBanner({ event }: { event: TripleEvent }) {
  return <div className={`feed-triple feed-triple--${event}`}>{TRIPLE[event].title}</div>;
}

/** What the roll cost in energy, with undo and a field for what was really put into it. */
function KostenZeile({ entryId, kosten }: { entryId: number; kosten: EnergieKosten }) {
  const { legeZurueck, setzeKosten } = useDicePanel();
  // Not taken off yet: a confirmation is still open.
  if (kosten.offen) return null;
  return (
    <div className="feed-verbrauch muted">
      {kosten.posten.map((p, i) => (
        <span className="feed-kosten" key={p.energie}>
          {kosten.zurueck ? KOSTEN.zurueck(p) : KOSTEN.text(p)}
          {!kosten.zurueck && (
            // A new amount from the server starts the field afresh.
            <KostenBetrag key={p.voll} name={p.name} betrag={p.voll} onSetze={(b) => setzeKosten(entryId, i, b)} />
          )}
        </span>
      ))}
      {!kosten.zurueck && kosten.posten.some((p) => p.genommen > 0) && (
        <button className="small" title={KOSTEN.zurueckHint} onClick={() => legeZurueck(entryId)}>
          {VERBRAUCH.zurueck}
        </button>
      )}
    </div>
  );
}

function KostenBetrag({ name, betrag, onSetze }: { name: string; betrag: number; onSetze: (betrag: number) => void }) {
  const [text, setText] = useState(String(betrag));
  const wert = /^\d+$/.test(text.trim()) ? Number(text) : null;
  const gueltig = wert !== null && wert <= MAX_KOSTEN && wert !== betrag;
  return (
    <form
      className="feed-kosten-betrag"
      onSubmit={(e) => {
        e.preventDefault();
        if (gueltig) onSetze(wert);
      }}
    >
      <input inputMode="numeric" value={text} aria-label={KOSTEN.betrag(name)} title={KOSTEN.betragHint} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="small" disabled={!gueltig}>
        {KOSTEN.setzen}
      </button>
    </form>
  );
}

function RollView({ entry, grouped }: { entry: RollFeedEntry; grouped?: boolean }) {
  const { user } = useAuth();
  const { diceCode, legeZurueck } = useDicePanel();
  const { roll } = entry;
  const isProbe = roll.mode === 'probe';
  const verbrauch = isProbe ? roll.verbrauch : undefined;
  const mine = entry.authorUserId === user.id;
  // Ein erzwungener Wurf (siehe ForcedTag/roll.pending.force) hat nie einen
  // wartenden Werfer, der bestätigen könnte — die Spielleitung darf hier
  // einspringen (server erlaubt es serverseitig genauso, siehe roll.confirm
  // in ws.ts).
  const canConfirm = mine || (user.isGm && isProbe && !!roll.forcedByGm);
  // Solange Bestätigungen offen sind, steht das Ergebnis bewusst noch nicht
  // fest — eine ausstehende 20 könnte den Wurf ohnehin zum Patzer machen.
  const outcome = !roll.resolved
    ? 'open'
    : isProbe
      ? roll.criticalFailure
        ? 'crit'
        : roll.criticalSuccess
          ? 'critsuccess'
          : roll.success
            ? roll.narrow
              ? 'narrow'
              : 'success'
            : 'fail'
      : roll.flagged
        ? 'flagged'
        : '';
  const title = roll.label;
  // Welche Würfel überhaupt geworfen wurden, ist sonst reine Ratesache am
  // Ergebnis — ein Titel/Favorit verdeckt den Ausdruck ja gerade. Bei einer
  // Probe zählt nur Anzahl/Seiten (immer W20), der Erleichterung/Erschwernis-
  // Modifikator steht schon separat daneben.
  const notation = isProbe
    ? exprText({ kind: 'dice', count: roll.n, sides: 20 }, diceCode)
    : exprText(roll.expression, diceCode);
  // Pro Würfel der passende Seitenzahl — bei einem gemischten Ausdruck
  // (z. B. „1w6+1w20") ist das NICHT für alle Würfel dasselbe.
  const diceSides = isProbe ? roll.dice.map(() => 20) : diceSidesForExpression(roll.expression);
  const tripleEvent = detectTripleEvent(roll.dice, diceSides);
  // Formel aus mehreren Probe-Namen: die Würfel zerfallen der Reihe nach in
  // Teile, jeder mit eigenem Zielwert (nur Anzeige, das Gesamtergebnis bleibt
  // die Summe über alle gegen den gemeinsamen Zielwert). Eine Probe mit nur
  // einem Teil sieht aus wie jede andere.
  const showTarget = mine || user.isGm;
  const partRows =
    isProbe && roll.parts && roll.parts.length > 1
      ? (() => {
          let at = 0;
          return roll.parts.map((p) => {
            const dice = roll.dice.slice(at, at + p.n);
            at += p.n;
            const sum = dice.reduce((a, b) => a + b, 0);
            return { part: p, dice, sum, ok: sum <= p.probeZahl };
          });
        })()
      : null;
  // "2*2w6": jede Wiederholung bekommt eine Zeile mit ihren Würfeln und ihrem
  // Ergebnis (Wurf 1, Wurf 2). Würfel außerhalb einer Wiederholung ("1w20+2*1w6")
  // stehen als lose Zeile ohne Summe davor, dazwischen oder danach, damit jeder
  // Würfel irgendwo auftaucht. Das Gesamtergebnis steht darunter.
  const wiederholungen =
    !isProbe && roll.gruppen && roll.gruppen.length > 1
      ? (() => {
          const rows: { label: string; start: number; dice: number[]; summe: number | null }[] = [];
          let at = 0;
          roll.gruppen.forEach((g, i) => {
            if (g.start > at) rows.push({ label: '', start: at, dice: roll.dice.slice(at, g.start), summe: null });
            rows.push({ label: `Wurf ${i + 1}`, start: g.start, dice: roll.dice.slice(g.start, g.start + g.n), summe: g.summe });
            at = g.start + g.n;
          });
          if (at < roll.dice.length) rows.push({ label: '', start: at, dice: roll.dice.slice(at), summe: null });
          return rows;
        })()
      : null;

  // Innerhalb eines Gruppenwurf-Blocks (siehe FeedEntryView unten) trägt EIN
  // neutraler Rand den ganzen Block als Klammer — bewusst nicht eingefärbt,
  // sonst ließe sich die Klammer selbst leicht mit einer Erfolg/Fehlschlag-
  // Farbe verwechseln (rot/grün-Themes!). Die Erfolgsfarbe pro Zeile bleibt
  // trotzdem: sie steckt in derselben feed-roll--{outcome}-Klasse wie sonst
  // auch (Text UND — von feed-roll--grouped überschrieben — Randfarbe).
  const outcomeClass = outcome ? `feed-roll--${outcome}` : '';
  const rollClass = grouped ? `${outcomeClass} feed-roll--grouped`.trim() : outcomeClass;
  return (
    <div className={`feed-entry feed-roll${rollClass ? ` ${rollClass}` : ''}`}>
      <div className="feed-roll-head">
        <span className="feed-time">{formatTime(entry.createdAt)}</span>
        <strong>{entry.authorName}</strong>
        {title && <span className="feed-roll-title">{title}</span>}
        <span className="feed-roll-notation muted">({notation})</span>
        {isProbe && roll.forcedByGm && <ForcedTag />}
        <VisibilityTag visibility={entry.visibility} />
      </div>
      {partRows && (
        <div className="feed-parts">
          {partRows.map((r, i) => (
            <div key={i} className={`feed-part feed-part--${r.ok ? 'ok' : 'over'}`}>
              <span className="feed-part-label">{r.part.label}</span>
              <span className="feed-dice">
                {r.dice.map((d, j) => (
                  <Die key={j} value={d} sides={20} code={diceCode} />
                ))}
              </span>
              <span className="feed-part-sum">
                = {r.sum}
                {showTarget && <span className="muted"> / {r.part.probeZahl}</span>}
              </span>
              <span className="feed-part-mark" title={r.ok ? PART.ok : PART.over} aria-label={r.ok ? PART.ok : PART.over}>
                {r.ok ? '✓' : '✗'}
              </span>
            </div>
          ))}
        </div>
      )}
      {wiederholungen && (
        <div className="feed-parts feed-parts--summe">
          {wiederholungen.map((r, i) => (
            <div key={i} className="feed-part">
              <span className="feed-part-label">{r.label}</span>
              <span className="feed-dice">
                {r.dice.map((d, j) => (
                  <Die key={j} value={d} sides={diceSides[r.start + j]} code={diceCode} />
                ))}
              </span>
              <span className="feed-part-sum">{r.summe != null && <>= {r.summe}</>}</span>
            </div>
          ))}
        </div>
      )}
      <div className="feed-roll-body">
        {!partRows && !wiederholungen && (
          <span className="feed-dice">
            {roll.dice.map((d, i) => (
              <Die
                key={i}
                value={d}
                sides={diceSides[i]}
                code={diceCode}
                attr={isProbe ? roll.attrParts?.[i] : undefined}
              />
            ))}
          </span>
        )}
        <span className="feed-roll-sum">
          = <strong>{roll.adjustedSum}</strong>
          {/* Der Zielwert verrät den Attributs-/Talentwert dahinter — nur der
              Werfer selbst und die Spielleitung sehen ihn, andere Spieler nur
              Würfel, Summe und Erfolg/Misserfolg. */}
          {isProbe && showTarget && <span className="muted"> / {roll.probeZahl}</span>}
          {/* Modifikator immer sichtbar, wenn gesetzt — sonst wäre eine
              Erleichterung/Erschwernis für alle anderen unsichtbar angewendet. */}
          {isProbe && roll.modifier !== 0 && (
            <span className="feed-roll-mod" title="Erleichterung/Erschwernis der Spielleitung">
              {' '}
              ({roll.modifier > 0 ? '+' : ''}
              {roll.modifier})
            </span>
          )}
        </span>
        {isProbe && roll.resolved && (
          <span className="feed-roll-outcome">
            {roll.criticalFailure
              ? OUTCOME.criticalFailure
              : roll.criticalSuccess
                ? OUTCOME.criticalSuccess
                : roll.success
                  ? roll.narrow
                    ? OUTCOME.narrow
                    : OUTCOME.success
                  : OUTCOME.failure}
          </span>
        )}
        {/* „/master"/„/wild": derselbe Platz, den eine Probe für Erfolg/
            Fehlschlag nutzt, mit dem serverseitig nachgeschlagenen Text. */}
        {!isProbe && roll.outcomeLabel && <span className="feed-roll-outcome">{roll.outcomeLabel}</span>}
        {/* Waffen-Schaden-Wurf: die RD der Waffe steht direkt neben dem
            Ergebnis, damit sie niemand von Hand nachtragen muss. */}
        {!isProbe && roll.schaerfe !== undefined && (
          <span className="feed-roll-rd muted" title="Geschärfte Waffe: 10 % mehr Schaden, bereits eingerechnet">
            Geschärft +{roll.schaerfe}
          </span>
        )}
        {!isProbe && roll.munition && (
          <span className="feed-roll-rd muted" title="Zusatz durch die Munition, bereits eingerechnet">
            {munitionsZusatzText(roll.munition)}
          </span>
        )}
        {!isProbe && roll.rd && (
          <span className="feed-roll-rd muted" title="Rüstungsdurchdringung">
            RD {roll.rd}
          </span>
        )}
      </div>
      {tripleEvent && <TripleBanner event={tripleEvent} />}
      <Confirmations confirmations={roll.confirmations} />
      <PendingConfirmations entryId={entry.id} pending={roll.pending} mine={canConfirm} />
      {isProbe && roll.kosten && <KostenZeile entryId={entry.id} kosten={roll.kosten} />}
      {verbrauch && (
        <div className="feed-verbrauch muted">
          {VERBRAUCH.text(verbrauch)}
          {!verbrauch.leer && !verbrauch.zurueck && (
            <button className="small" title={VERBRAUCH.zurueckHint} onClick={() => legeZurueck(entry.id)}>
              {VERBRAUCH.zurueck}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Kanonischer Text, den DicePanel für „---"/„/line" sendet — egal wie viele
// Bindestriche getippt wurden, gespeichert wird immer derselbe Marker.
const DIVIDER_TEXT = /^-{3,}$/;

export default function FeedEntryView({ entry, grouped }: { entry: FeedEntry; grouped?: boolean }) {
  if (entry.kind === 'roll') return <RollView entry={entry} grouped={grouped} />;
  if (DIVIDER_TEXT.test(entry.text.trim())) {
    return <hr className="feed-divider" />;
  }
  return (
    <div className={`feed-entry feed-msg${entry.isMe ? ' feed-msg--me' : ''}`}>
      <span className="feed-time">{formatTime(entry.createdAt)}</span>
      {entry.isMe ? (
        <span className="feed-text">
          <strong>{entry.authorName}</strong> {entry.text}
        </span>
      ) : (
        <span className="feed-text">
          <strong>{entry.authorName}:</strong> {entry.text}
        </span>
      )}{' '}
      <VisibilityTag visibility={entry.visibility} />
    </div>
  );
}
