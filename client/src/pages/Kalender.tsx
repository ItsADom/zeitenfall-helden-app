// In-game calendar per group: today's date, the daily weather roll and a
// diary of entries per day. See docs/concepts/calendar.md; the date
// arithmetic lives in shared/src/kalender.ts, the API in server/src/kalender/.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BLOECKE_PRO_JAHR,
  GOETTERMONATE,
  MONATE,
  WOCHENTAGE,
  WOCHENTAGE_KURZ,
  blockName,
  blockVon,
  datumText,
  jahrText,
  kalenderBlock,
  montagFuer,
  wochentag,
  zerlegeTag,
} from 'shared';
import type { KalenderAntwort, KalenderAnzeige, KalenderBlock, KalenderEintrag, KalenderLiveNachricht, KalenderMitglied } from 'shared';
import { useAuth } from '../App';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../api';
import { Dialog } from '../components/Dialog';

interface Gruppe {
  id: number;
  name: string;
}
interface OrtKurz {
  id: number;
  kartenId: number;
  kartenName: string;
  name: string;
}

const SPEICHER_GRUPPE = 'kalender.gruppe';
function lies(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function schreib(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    // private mode: not remembered
  }
}

/**
 * Live updates: the server's channel (/ws/kalender/<gruppeId>,
 * server/src/kalender/live.ts) only says "changed"; we refetch over REST.
 * A burst of pings collapses into one refetch; after a reconnect we fetch
 * once for anything missed.
 */
function useKalenderLive(gruppeId: number | null, nachladen: () => void): void {
  const cb = useRef(nachladen);
  cb.current = nachladen;
  useEffect(() => {
    if (gruppeId === null) return;
    let aktiv = true;
    let ws: WebSocket | null = null;
    let wiederTimer: number | undefined;
    let sammelTimer: number | undefined;
    let versuche = 0;
    const verbinde = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws/kalender/${gruppeId}`);
      ws.onopen = () => {
        if (versuche > 0) cb.current();
        versuche = 0;
      };
      ws.onmessage = (ev) => {
        let msg: KalenderLiveNachricht | null = null;
        try {
          msg = JSON.parse(String(ev.data)) as KalenderLiveNachricht;
        } catch {
          return;
        }
        if (msg?.type !== 'kalender.geaendert' || msg.gruppeId !== gruppeId) return;
        window.clearTimeout(sammelTimer);
        sammelTimer = window.setTimeout(() => aktiv && cb.current(), 150);
      };
      ws.onclose = (ev) => {
        if (!aktiv) return;
        // 4403: no longer in the group; refetch so the page says so.
        if (ev.code === 4403) cb.current();
        versuche++;
        wiederTimer = window.setTimeout(verbinde, Math.min(30_000, 1000 * 2 ** Math.min(versuche, 5)));
      };
    };
    verbinde();
    return () => {
      aktiv = false;
      window.clearTimeout(wiederTimer);
      window.clearTimeout(sammelTimer);
      ws?.close();
    };
  }, [gruppeId]);
}

function fehlerText(e: unknown): string {
  return e instanceof Error ? e.message : 'Das hat nicht geklappt.';
}

export default function Kalender() {
  const { user } = useAuth();
  const istGm = user.isGm;
  const [gruppen, setGruppen] = useState<Gruppe[] | null>(null);
  const [gruppeId, setGruppeId] = useState<number | null>(null);
  // The answer carries the group it belongs to (see CLAUDE.md: async state keeps its key).
  const [geladen, setGeladen] = useState<{ gruppeId: number; daten: KalenderAntwort } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [block, setBlock] = useState<{ jahr: number; index: number } | null>(null);
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [dialog, setDialog] = useState<null | 'datum' | 'einstellungen'>(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  useEffect(() => {
    let aktuell = true;
    apiGet<{ gruppen: Gruppe[] }>('/api/kalender/gruppen')
      .then(({ gruppen: g }) => {
        if (!aktuell) return;
        setGruppen(g);
        const gemerkt = Number(lies(SPEICHER_GRUPPE));
        setGruppeId(g.find((x) => x.id === gemerkt)?.id ?? g[0]?.id ?? null);
      })
      .catch((e) => aktuell && setFehler(fehlerText(e)));
    return () => {
      aktuell = false;
    };
  }, []);

  // The group on screen right now: an answer for another group (the user
  // switched while it was on its way) is dropped instead of replacing it.
  const gezeigt = useRef<number | null>(null);
  gezeigt.current = gruppeId;
  const laden = useCallback((g: number, istAktuell: () => boolean = () => true) => {
    apiGet<KalenderAntwort>(`/api/kalender/${g}`)
      .then((daten) => istAktuell() && gezeigt.current === g && setGeladen({ gruppeId: g, daten }))
      .catch((e) => istAktuell() && gezeigt.current === g && setFehler(fehlerText(e)));
  }, []);

  useEffect(() => {
    if (gruppeId === null) return;
    let aktuell = true;
    laden(gruppeId, () => aktuell);
    // Live updates come over useKalenderLive; this also catches anything a
    // sleeping tab missed while its socket was down.
    const sichtbar = () => document.visibilityState === 'visible' && laden(gruppeId, () => aktuell);
    document.addEventListener('visibilitychange', sichtbar);
    return () => {
      aktuell = false;
      document.removeEventListener('visibilitychange', sichtbar);
    };
  }, [gruppeId, laden]);

  useKalenderLive(gruppeId, () => gruppeId !== null && laden(gruppeId));

  const daten = geladen?.gruppeId === gruppeId ? geladen.daten : null;

  // Show today's month on first load and after switching groups.
  useEffect(() => {
    setBlock(null);
    setGewaehlt(null);
  }, [gruppeId]);
  useEffect(() => {
    if (!daten || block) return;
    const start = daten.heute ?? 0;
    const b = blockVon(start);
    setBlock({ jahr: b.jahr, index: b.index });
    if (daten.heute !== null) setGewaehlt(daten.heute);
  }, [daten, block]);

  /** Runs a write; its answer is the new state of the calendar. */
  async function ausfuehren(f: () => Promise<KalenderAntwort>): Promise<boolean> {
    if (gruppeId === null) return false;
    setBeschaeftigt(true);
    setFehler(null);
    try {
      const neu = await f();
      setGeladen({ gruppeId, daten: neu });
      return true;
    } catch (e) {
      setFehler(fehlerText(e));
      return false;
    } finally {
      setBeschaeftigt(false);
    }
  }

  const basis = gruppeId === null ? '' : `/api/kalender/${gruppeId}`;

  if (gruppen === null) return <p className="muted">{fehler ?? 'Lade…'}</p>;
  if (gruppen.length === 0) {
    return (
      <div className="kal-seite">
        <h1>Kalender</h1>
        <p className="muted">Ohne Charakter in einer Gruppe gibt es keinen Kalender.</p>
      </div>
    );
  }

  const aktuellerBlock = block ? kalenderBlock(block.jahr, block.index) : null;

  return (
    <div className="kal-seite">
      <div className="kal-kopf">
        <h1>Kalender</h1>
        {(gruppen.length > 1 || istGm) && (
          <select
            className="kal-gruppe"
            aria-label="Gruppe"
            value={gruppeId ?? ''}
            onChange={(e) => {
              const g = Number(e.target.value);
              setGruppeId(g);
              schreib(SPEICHER_GRUPPE, String(g));
            }}
          >
            {gruppen.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {fehler && <p className="error">{fehler}</p>}
      {!daten || !aktuellerBlock ? (
        <p className="muted">Lade…</p>
      ) : (
        <>
          <Heute
            daten={daten}
            istGm={istGm}
            userId={user.id}
            beschaeftigt={beschaeftigt}
            onWuerfeln={(tag) => void ausfuehren(() => apiPost(`${basis}/wetter`, { tag }))}
            onNeuerTag={() => void ausfuehren(() => apiPost(`${basis}/neuer-tag`))}
            onDatum={() => setDialog('datum')}
            onEinstellungen={() => setDialog('einstellungen')}
            onZeigen={(t) => {
              const b = blockVon(t);
              setBlock({ jahr: b.jahr, index: b.index });
              setGewaehlt(t);
            }}
          />
          <div className="kal-raster">
            <MonatsGitter
              block={aktuellerBlock}
              daten={daten}
              gewaehlt={gewaehlt}
              onWaehle={setGewaehlt}
              onBlock={(d) => setBlock({ jahr: aktuellerBlock.jahr, index: aktuellerBlock.index + d })}
            />
            {gewaehlt !== null && (
              <TagPanel
                key={gewaehlt}
                tag={gewaehlt}
                daten={daten}
                istGm={istGm}
                userId={user.id}
                basis={basis}
                beschaeftigt={beschaeftigt}
                ausfuehren={ausfuehren}
                gruppeId={gruppeId!}
              />
            )}
          </div>
        </>
      )}

      {daten && dialog === 'datum' && (
        <DatumDialog
          daten={daten}
          vorschlag={gewaehlt ?? daten.heute ?? 0}
          onClose={() => setDialog(null)}
          onSetzen={async (tag) => {
            if (await ausfuehren(() => apiPut(`${basis}/heute`, { tag }))) {
              setDialog(null);
              const b = blockVon(tag);
              setBlock({ jahr: b.jahr, index: b.index });
              setGewaehlt(tag);
            }
          }}
        />
      )}
      {daten && dialog === 'einstellungen' && (
        <EinstellungenDialog
          daten={daten}
          onClose={() => setDialog(null)}
          onSpeichern={async (werte, wochentagHeute) => {
            let ok = await ausfuehren(() => apiPut(`${basis}/einstellungen`, werte));
            if (ok && wochentagHeute !== null && daten.heute !== null) {
              const anker = montagFuer(daten.heute, wochentagHeute);
              if (anker !== null) ok = await ausfuehren(() => apiPut(`${basis}/montag`, { tag: anker }));
            }
            if (ok) setDialog(null);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function wetterText(w: { wurf: number | null; zweiter: number | null }): string {
  if (w.wurf === null) return '';
  return w.zweiter !== null ? `${w.wurf} (zweiter Wurf ${w.zweiter})` : String(w.wurf);
}

function Heute({
  daten,
  istGm,
  userId,
  beschaeftigt,
  onWuerfeln,
  onNeuerTag,
  onDatum,
  onEinstellungen,
  onZeigen,
}: {
  daten: KalenderAntwort;
  istGm: boolean;
  userId: number;
  beschaeftigt: boolean;
  onWuerfeln: (tag: number) => void;
  onNeuerTag: () => void;
  onDatum: () => void;
  onEinstellungen: () => void;
  onZeigen: (tag: number) => void;
}) {
  const heute = daten.heute;
  const w = heute !== null ? daten.wetter[heute] : undefined;
  const macher = daten.reihenfolge.find((m) => m.id === w?.wettermacherId);
  const darfWuerfeln = !!w && w.wurf === null && (istGm || macher?.ownerUserId === userId);
  return (
    <section className="kal-heute">
      {heute === null ? (
        <p className="kal-datum muted">Noch kein Datum gesetzt.</p>
      ) : (
        <button type="button" className="kal-datum kal-linkknopf" onClick={() => onZeigen(heute)} title="Im Kalender zeigen">
          {datumText(heute, daten.anzeige)}
        </button>
      )}
      {w && (
        <p className="kal-wetter-zeile">
          <span className="kal-etikett">Wetter</span>
          {w.wurf !== null ? (
            <>
              <strong className="kal-wurf">{wetterText(w)}</strong>
              <span className="muted"> · {w.gewuerfeltVon}</span>
            </>
          ) : (
            <span className="muted">{w.wettermacherName ? `${w.wettermacherName} würfelt` : 'Kein Wettermacher'}</span>
          )}
          {darfWuerfeln && (
            <button type="button" className="small" disabled={beschaeftigt} onClick={() => onWuerfeln(heute!)}>
              🎲 {istGm && macher?.ownerUserId !== userId ? 'Für Wettermacher würfeln' : 'Wetter würfeln'}
            </button>
          )}
        </p>
      )}
      {istGm && (
        <div className="kal-gm-knoepfe">
          {heute !== null && (
            <button
              type="button"
              className="small"
              disabled={beschaeftigt}
              onClick={onNeuerTag}
              title="Einen Tag weiter. Setzt wie „Neuer Spieltag“ Schicksalspunkte und Training zurück und ruft den nächsten Wettermacher auf."
            >
              ☀ Neuer Tag
            </button>
          )}
          <button type="button" className="small" disabled={beschaeftigt} onClick={onDatum}>
            Datum setzen…
          </button>
          <button type="button" className="small" disabled={beschaeftigt} onClick={onEinstellungen}>
            Einstellungen…
          </button>
        </div>
      )}
    </section>
  );
}

function MonatsGitter({
  block,
  daten,
  gewaehlt,
  onWaehle,
  onBlock,
}: {
  block: KalenderBlock;
  daten: KalenderAntwort;
  gewaehlt: number | null;
  onWaehle: (tag: number) => void;
  onBlock: (delta: number) => void;
}) {
  const mitEintrag = useMemo(() => {
    const m = new Map<number, number>();
    for (const e of daten.eintraege) m.set(e.tag, (m.get(e.tag) ?? 0) + 1);
    return m;
  }, [daten.eintraege]);
  const tage = Array.from({ length: block.laenge }, (_, i) => block.erster + i);
  // Months start on their weekday; the Namenlose Tage have none and stand in a plain row.
  const versatz = block.art === 'monat' ? (wochentag(block.erster, daten.anzeige.montagTag) ?? 0) : 0;
  return (
    <section className="kal-monat">
      <div className="kal-monat-kopf">
        <button type="button" className="small" onClick={() => onBlock(-1)} aria-label="Vorheriger Monat">
          ‹
        </button>
        <h2>
          {blockName(block, daten.anzeige)} <span className="muted">{jahrText(block.jahr, daten.anzeige)}</span>
        </h2>
        <button type="button" className="small" onClick={() => onBlock(1)} aria-label="Nächster Monat">
          ›
        </button>
      </div>
      {block.art === 'namenlos' && <p className="muted kal-hinweis">Die Namenlosen Tage stehen außerhalb der Woche.</p>}
      <div className={`kal-gitter${block.art === 'namenlos' ? ' kal-gitter--namenlos' : ''}`}>
        {block.art === 'monat' &&
          WOCHENTAGE_KURZ.map((w) => (
            <div key={w} className="kal-wt" aria-hidden="true">
              {w}
            </div>
          ))}
        {block.art === 'monat' && Array.from({ length: versatz }, (_, i) => <div key={`l${i}`} aria-hidden="true" />)}
        {tage.map((t) => {
          const w = daten.wetter[t];
          const n = mitEintrag.get(t) ?? 0;
          const d = zerlegeTag(t);
          const klassen = ['kal-tag'];
          if (t === daten.heute) klassen.push('kal-tag--heute');
          if (t === gewaehlt) klassen.push('kal-tag--gewaehlt');
          return (
            <button
              key={t}
              type="button"
              className={klassen.join(' ')}
              aria-pressed={t === gewaehlt}
              aria-label={datumText(t, daten.anzeige)}
              onClick={() => onWaehle(t)}
            >
              <span className="kal-tag-zahl">{d.tag}</span>
              {w?.wurf != null && (
                <span className="kal-tag-wetter" title={`Wetter ${wetterText(w)}`}>
                  {w.wurf}
                </span>
              )}
              {n > 0 && <span className="kal-tag-punkt" title={n === 1 ? '1 Eintrag' : `${n} Einträge`} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function TagPanel({
  tag,
  daten,
  istGm,
  userId,
  basis,
  beschaeftigt,
  ausfuehren,
  gruppeId,
}: {
  tag: number;
  daten: KalenderAntwort;
  istGm: boolean;
  userId: number;
  basis: string;
  beschaeftigt: boolean;
  ausfuehren: (f: () => Promise<KalenderAntwort>) => Promise<boolean>;
  gruppeId: number;
}) {
  const eintraege = daten.eintraege.filter((e) => e.tag === tag);
  const w = daten.wetter[tag];
  const macher = daten.reihenfolge.find((m) => m.id === w?.wettermacherId);
  const [orte, setOrte] = useState<OrtKurz[] | null>(null);
  const [text, setText] = useState('');
  const [ortId, setOrtId] = useState('');
  const [privat, setPrivat] = useState(false);
  const [korrektur, setKorrektur] = useState<{ wurf: string; zweiter: string } | null>(null);

  useEffect(() => {
    let aktuell = true;
    apiGet<{ orte: OrtKurz[] }>(`/api/kalender/${gruppeId}/orte`)
      .then((r) => aktuell && setOrte(r.orte))
      .catch(() => aktuell && setOrte([]));
    return () => {
      aktuell = false;
    };
  }, [gruppeId]);

  return (
    <section className="kal-tagpanel">
      <h2>{datumText(tag, daten.anzeige)}</h2>
      {tag === daten.heute && <p className="kal-heute-marke">Heute</p>}
      {w && (
        <div className="kal-wetter-zeile">
          <span className="kal-etikett">Wetter</span>
          {w.wurf !== null ? (
            <>
              <strong className="kal-wurf">{wetterText(w)}</strong>
              <span className="muted">
                {' '}
                · {w.gewuerfeltVon}
                {w.wettermacherName && w.gewuerfeltVon !== w.wettermacherName ? ` für ${w.wettermacherName}` : ''}
              </span>
            </>
          ) : (
            <span className="muted">{w.wettermacherName ? `offen, ${w.wettermacherName} ist dran` : 'offen'}</span>
          )}
          {w.wurf === null && tag !== daten.heute && (istGm || macher?.ownerUserId === userId) && (
            <button type="button" className="small" disabled={beschaeftigt} onClick={() => void ausfuehren(() => apiPost(`${basis}/wetter`, { tag }))}>
              🎲 Würfeln
            </button>
          )}
          {istGm && !korrektur && (
            <button
              type="button"
              className="kal-linkknopf"
              onClick={() => setKorrektur({ wurf: w.wurf === null ? '' : String(w.wurf), zweiter: w.zweiter === null ? '' : String(w.zweiter) })}
            >
              korrigieren
            </button>
          )}
        </div>
      )}
      {w && korrektur && (
        <form
          className="kal-korrektur"
          onSubmit={(e) => {
            e.preventDefault();
            const wurf = korrektur.wurf.trim() === '' ? null : Number(korrektur.wurf);
            const zweiter = korrektur.zweiter.trim() === '' ? null : Number(korrektur.zweiter);
            void ausfuehren(() => apiPut(`${basis}/wetter/${tag}`, { wurf, zweiter })).then((ok) => ok && setKorrektur(null));
          }}
        >
          <label>
            Wurf
            <input type="number" min={1} max={20} value={korrektur.wurf} onChange={(e) => setKorrektur({ ...korrektur, wurf: e.target.value })} />
          </label>
          <label>
            Zweiter
            <input type="number" min={1} max={20} value={korrektur.zweiter} onChange={(e) => setKorrektur({ ...korrektur, zweiter: e.target.value })} />
          </label>
          <button type="submit" className="small" disabled={beschaeftigt}>
            Speichern
          </button>
          <button type="button" className="small" onClick={() => setKorrektur(null)}>
            Abbrechen
          </button>
          <span className="muted kal-hinweis">Leerer Wurf: Der Tag kann neu gewürfelt werden.</span>
        </form>
      )}

      {eintraege.length === 0 ? (
        <p className="muted">Keine Einträge.</p>
      ) : (
        <ul className="kal-eintraege">
          {eintraege.map((e) => (
            <EintragKarte key={e.id} e={e} istGm={istGm} userId={userId} basis={basis} orte={orte} beschaeftigt={beschaeftigt} ausfuehren={ausfuehren} />
          ))}
        </ul>
      )}

      <form
        className="kal-neu"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!text.trim()) return;
          void ausfuehren(() =>
            apiPost(`${basis}/eintraege`, { tag, text, ortId: ortId ? Number(ortId) : null, ...(istGm ? { privat } : {}) }),
          ).then((ok) => {
            if (ok) {
              setText('');
              setOrtId('');
              setPrivat(false);
            }
          });
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Was ist an diesem Tag geschehen?" rows={3} maxLength={4000} />
        <div className="kal-neu-zeile">
          <OrtWahl orte={orte} value={ortId} onChange={setOrtId} />
          {istGm && (
            <label className="kal-privat">
              <input type="checkbox" checked={privat} onChange={(e) => setPrivat(e.target.checked)} /> Nur für mich
            </label>
          )}
          <button type="submit" className="primary" disabled={beschaeftigt || !text.trim()}>
            Eintragen
          </button>
        </div>
      </form>
    </section>
  );
}

function OrtWahl({ orte, value, onChange }: { orte: OrtKurz[] | null; value: string; onChange: (v: string) => void }) {
  const mehrereKarten = new Set((orte ?? []).map((o) => o.kartenId)).size > 1;
  return (
    <select aria-label="Ort" value={value} onChange={(e) => onChange(e.target.value)} disabled={!orte || orte.length === 0}>
      <option value="">{orte && orte.length === 0 ? 'Keine bekannten Orte' : 'Ohne Ort'}</option>
      {(orte ?? []).map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
          {mehrereKarten ? ` (${o.kartenName})` : ''}
        </option>
      ))}
    </select>
  );
}

function EintragKarte({
  e,
  istGm,
  userId,
  basis,
  orte,
  beschaeftigt,
  ausfuehren,
}: {
  e: KalenderEintrag;
  istGm: boolean;
  userId: number;
  basis: string;
  orte: OrtKurz[] | null;
  beschaeftigt: boolean;
  ausfuehren: (f: () => Promise<KalenderAntwort>) => Promise<boolean>;
}) {
  const darfAendern = istGm || e.autorId === userId;
  const [bearbeiten, setBearbeiten] = useState<{ text: string; ortId: string } | null>(null);
  const [notiz, setNotiz] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  return (
    <li className={`kal-eintrag${e.privat ? ' kal-eintrag--privat' : ''}`}>
      <div className="kal-eintrag-kopf">
        <strong>{e.autorName}</strong>
        {e.privat && <span className="kal-marke">nur Spielleitung</span>}
        {e.ort && (
          <Link className="kal-ort" to={`/karte/${e.ort.kartenId}`} state={{ ort: e.ort.id }}>
            📍 {e.ort.name}
          </Link>
        )}
        {darfAendern && !bearbeiten && (
          <span className="kal-eintrag-aktionen">
            <button type="button" className="kal-linkknopf" onClick={() => setBearbeiten({ text: e.text, ortId: e.ort ? String(e.ort.id) : '' })}>
              bearbeiten
            </button>
            <button type="button" className="kal-linkknopf" onClick={() => setLoeschen(true)}>
              löschen
            </button>
          </span>
        )}
      </div>
      {bearbeiten ? (
        <form
          className="kal-neu"
          onSubmit={(ev) => {
            ev.preventDefault();
            void ausfuehren(() =>
              apiPatch(`${basis}/eintraege/${e.id}`, { text: bearbeiten.text, ortId: bearbeiten.ortId ? Number(bearbeiten.ortId) : null }),
            ).then((ok) => ok && setBearbeiten(null));
          }}
        >
          <textarea value={bearbeiten.text} onChange={(ev) => setBearbeiten({ ...bearbeiten, text: ev.target.value })} rows={3} maxLength={4000} />
          <div className="kal-neu-zeile">
            <OrtWahl orte={orte} value={bearbeiten.ortId} onChange={(v) => setBearbeiten({ ...bearbeiten, ortId: v })} />
            {istGm && e.autorId === userId && (
              <label className="kal-privat">
                <input
                  type="checkbox"
                  checked={e.privat}
                  onChange={(ev) => void ausfuehren(() => apiPatch(`${basis}/eintraege/${e.id}`, { privat: ev.target.checked }))}
                />{' '}
                Nur für mich
              </label>
            )}
            <button type="submit" className="small" disabled={beschaeftigt || !bearbeiten.text.trim()}>
              Speichern
            </button>
            <button type="button" className="small" onClick={() => setBearbeiten(null)}>
              Abbrechen
            </button>
          </div>
        </form>
      ) : (
        <p className="kal-text">{e.text}</p>
      )}
      {e.notizen.length > 0 && (
        <ul className="kal-notizen">
          {e.notizen.map((n) => (
            <li key={n.id}>
              <strong>{n.autorName}:</strong> {n.text}
              {(istGm || n.autorId === userId) && (
                <button
                  type="button"
                  className="kal-linkknopf kal-notiz-weg"
                  aria-label="Anmerkung löschen"
                  title="Anmerkung löschen"
                  onClick={() => void ausfuehren(() => apiDelete(`${basis}/notizen/${n.id}`))}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {notiz === null ? (
        <button type="button" className="kal-linkknopf kal-anfuegen" onClick={() => setNotiz('')}>
          + Anmerkung
        </button>
      ) : (
        <form
          className="kal-notiz-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!notiz.trim()) return;
            void ausfuehren(() => apiPost(`${basis}/eintraege/${e.id}/notizen`, { text: notiz })).then((ok) => ok && setNotiz(null));
          }}
        >
          <input type="text" value={notiz} onChange={(ev) => setNotiz(ev.target.value)} maxLength={2000} autoFocus placeholder="Anmerkung" />
          <button type="submit" className="small" disabled={beschaeftigt || !notiz.trim()}>
            Anfügen
          </button>
          <button type="button" className="small" onClick={() => setNotiz(null)}>
            Abbrechen
          </button>
        </form>
      )}
      <Dialog
        open={loeschen}
        onClose={() => setLoeschen(false)}
        title="Eintrag löschen?"
        footer={
          <>
            <button type="button" className="small" onClick={() => setLoeschen(false)}>
              Abbrechen
            </button>
            <button
              type="button"
              className="danger"
              disabled={beschaeftigt}
              onClick={() => void ausfuehren(() => apiDelete(`${basis}/eintraege/${e.id}`)).then(() => setLoeschen(false))}
            >
              Löschen
            </button>
          </>
        }
      >
        <p>Der Eintrag und seine Anmerkungen verschwinden aus dem Kalender.</p>
      </Dialog>
    </li>
  );
}

// ---------------------------------------------------------------------------
// GM dialogs

/** Picks a date: year as the group counts it, a block (month or Namenlose Tage), a day. */
function DatumDialog({
  daten,
  vorschlag,
  onClose,
  onSetzen,
}: {
  daten: KalenderAntwort;
  vorschlag: number;
  onClose: () => void;
  onSetzen: (tag: number) => void;
}) {
  const a = daten.anzeige;
  const start = blockVon(vorschlag);
  const [jahr, setJahr] = useState(String(start.jahr + a.jahrVersatz));
  const [index, setIndex] = useState(start.index);
  const [tag, setTag] = useState(vorschlag - start.erster + 1);
  const jahrZahl = Number(jahr);
  const gueltig = jahr.trim() !== '' && Number.isInteger(jahrZahl);
  const b = kalenderBlock(gueltig ? jahrZahl - a.jahrVersatz : start.jahr, index);
  const tagNr = b.erster + Math.min(tag, b.laenge) - 1;
  const richtung = daten.heute === null ? null : tagNr > daten.heute ? 'vor' : tagNr < daten.heute ? 'zurueck' : 'gleich';
  return (
    <Dialog
      open
      onClose={onClose}
      title="Datum setzen"
      footer={
        <>
          <button type="button" className="small" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="primary" disabled={!gueltig || richtung === 'gleich'} onClick={() => onSetzen(tagNr)}>
            Setzen
          </button>
        </>
      }
    >
      <div className="kal-datumwahl">
        <label>
          Tag
          <select value={Math.min(tag, b.laenge)} onChange={(e) => setTag(Number(e.target.value))}>
            {Array.from({ length: b.laenge }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}.
              </option>
            ))}
          </select>
        </label>
        <label>
          Monat
          <select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {Array.from({ length: BLOECKE_PRO_JAHR }, (_, i) => (
              <option key={i} value={i}>
                {blockName(kalenderBlock(0, i), a)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Jahr{a.jahrName ? ` (${a.jahrName})` : ''}
          <input type="number" value={jahr} onChange={(e) => setJahr(e.target.value)} />
        </label>
      </div>
      {gueltig && <p className="kal-hinweis">{datumText(tagNr, a)}</p>}
      <p className="muted kal-hinweis">
        {richtung === null
          ? 'Der Kalender beginnt mit diesem Tag.'
          : richtung === 'vor'
            ? 'Sprung nach vorn: Schicksalspunkte und Training werden einmal zurückgesetzt, der nächste Wettermacher ist dran.'
            : richtung === 'zurueck'
              ? 'Korrektur zurück: nichts wird zurückgesetzt. Der Wettermacher ist wieder der dieses Tages, sofern es einen gab.'
              : 'Das ist schon heute.'}
      </p>
    </Dialog>
  );
}

function EinstellungenDialog({
  daten,
  onClose,
  onSpeichern,
}: {
  daten: KalenderAntwort;
  onClose: () => void;
  onSpeichern: (
    werte: { jahrName: string; jahrVersatz: number; untertitel: string[]; reihenfolge: number[] },
    wochentagHeute: number | null,
  ) => void;
}) {
  const a: KalenderAnzeige = daten.anzeige;
  const [jahrName, setJahrName] = useState(a.jahrName);
  const [versatz, setVersatz] = useState(String(a.jahrVersatz));
  const [untertitel, setUntertitel] = useState<string[]>(a.untertitel);
  const [reihe, setReihe] = useState<KalenderMitglied[]>(daten.reihenfolge);
  const heutigerWt = daten.heute === null ? null : wochentag(daten.heute, a.montagTag);
  const [wt, setWt] = useState<number | null>(heutigerWt);
  const versatzZahl = Number(versatz);
  const gueltig = versatz.trim() !== '' && Number.isInteger(versatzZahl);
  const schieben = (i: number, d: number) => {
    const n = [...reihe];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    setReihe(n);
  };
  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title="Kalender einstellen"
      footer={
        <>
          <button type="button" className="small" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="primary"
            disabled={!gueltig}
            onClick={() =>
              onSpeichern(
                { jahrName, jahrVersatz: versatzZahl, untertitel, reihenfolge: reihe.map((m) => m.id) },
                wt !== heutigerWt ? wt : null,
              )
            }
          >
            Speichern
          </button>
        </>
      }
    >
      <div className="kal-einstellungen">
        <fieldset>
          <legend>Jahreszählung</legend>
          <label>
            Name
            <input type="text" value={jahrName} maxLength={30} onChange={(e) => setJahrName(e.target.value)} placeholder="z. B. BF" />
          </label>
          <label>
            Versatz
            <input type="number" value={versatz} onChange={(e) => setVersatz(e.target.value)} />
          </label>
        </fieldset>

        {daten.heute !== null && heutigerWt !== null && (
          <fieldset>
            <legend>Wochentag</legend>
            <label>
              Heute ist ein
              <select value={wt ?? 0} onChange={(e) => setWt(Number(e.target.value))}>
                {WOCHENTAGE.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted kal-hinweis">Gilt für alle Gruppen: Die Woche läuft überall gleich.</p>
          </fieldset>
        )}

        <fieldset>
          <legend>Beinamen der Monate</legend>
          <div className="kal-untertitel">
            {MONATE.map((m, i) => (
              <label key={m}>
                {m}
                <input
                  type="text"
                  value={untertitel[i]}
                  maxLength={30}
                  onChange={(e) => setUntertitel(untertitel.map((u, j) => (j === i ? e.target.value : u)))}
                />
              </label>
            ))}
          </div>
          <button type="button" className="kal-linkknopf" onClick={() => setUntertitel([...GOETTERMONATE])}>
            Göttermonate eintragen
          </button>
        </fieldset>

        <fieldset>
          <legend>Reihenfolge der Wettermacher</legend>
          {reihe.length === 0 ? (
            <p className="muted">Die Gruppe hat keine Charaktere.</p>
          ) : (
            <ol className="kal-reihe">
              {reihe.map((m, i) => (
                <li key={m.id}>
                  <span>{m.name}</span>
                  {m.id === daten.wettermacherHeute && <span className="kal-marke">heute</span>}
                  <button type="button" className="small" disabled={i === 0} onClick={() => schieben(i, -1)} aria-label={`${m.name} nach oben`}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="small"
                    disabled={i === reihe.length - 1}
                    onClick={() => schieben(i, 1)}
                    aria-label={`${m.name} nach unten`}
                  >
                    ↓
                  </button>
                </li>
              ))}
            </ol>
          )}
        </fieldset>
      </div>
    </Dialog>
  );
}
