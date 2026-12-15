// "Ortspläne" in the VTT's Szenen flyout (world map phase 2, step 8): load a
// place's map into a new scene, save the active scene into a place plan,
// and keep a linked scene in step with its plan.
//
// Only explicit clicks copy anything; the table's continuous saving never
// reaches a plan. A save redraws the plan's picture on the world map right
// away (weltkarte/api.ts: erneuerePlanbild), from the plan's player-visible
// data. Every copy itself runs on the server (server/src/weltkarte/tisch.ts).
//
// The list loads when the section opens and again when the window regains
// focus, so a place just set on the world map in another tab is there on
// return. No live subscription.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BoardSettings } from '@shared/boardProtocol';
import type { KartenArt, KartenOrt, OrtTyp } from 'shared';
import { ApiError, apiGet, apiPost } from '../api';
import { useDicePanel } from './dice/DicePanelProvider';
import { erneuerePlanbild, type KarteInfo } from '../weltkarte/api';
import { farbeVon, typName } from '../weltkarte/darstellung';
import { Glyphe } from '../weltkarte/glyphen';

interface TischKarte {
  id: number;
  name: string;
  art: KartenArt;
  hatPlan: boolean;
  hatBild: boolean;
  entwurf: boolean;
  gruppenKarte: boolean;
  darfSpeichern: boolean;
}

interface TischOrt {
  id: number;
  name: string;
  typ: OrtTyp;
  herkunft: KartenOrt['herkunft'];
  gruppeId: number | null;
  mapId: number;
  pfad: string[];
  karten: TischKarte[];
  darfPlanAnlegen: boolean;
}

interface Auswahl {
  ansicht: number | null;
  orte: TischOrt[];
}

type Modus = 'laden' | 'speichern' | null;

const basis = (gruppeId: number) => `/api/weltkarte/tisch/${gruppeId}`;
const meldung = (e: unknown, sonst: string) => (e instanceof ApiError || e instanceof Error ? e.message : sonst);
const ladbar = (k: TischKarte) => (k.art === 'plan' ? k.hatPlan : k.hatBild);

export function VttOrtsplaene({ board, isGm }: { board: BoardSettings; isGm: boolean }) {
  const { listScenes } = useDicePanel();
  const gruppeId = board.groupId;
  // The answer carries the group it belongs to, so a stale one is never shown (CLAUDE.md).
  const [geladen, setGeladen] = useState<{
    gruppeId: number;
    daten: Auswahl;
  } | null>(null);
  const auswahl = geladen?.gruppeId === gruppeId ? geladen.daten : null;
  const [ladeFehler, setLadeFehler] = useState('');
  const [modus, setModus] = useState<Modus>(null);
  const [suche, setSuche] = useState('');
  // A linked scene's picker starts on its own place (other floors one click away); this widens it.
  const [alleOrte, setAlleOrte] = useState(false);
  const oeffne = (m: Exclude<Modus, null>) => {
    setModus((jetzt) => (jetzt === m ? null : m));
    setAlleOrte(false);
  };
  const [nebelKomplett, setNebelKomplett] = useState(false);
  const [neuOrtId, setNeuOrtId] = useState<number | null>(null);
  const [neuName, setNeuName] = useState('');
  const [scharf, setScharf] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [status, setStatus] = useState<{
    text: string;
    fehler: boolean;
  } | null>(null);
  const [stand, setStand] = useState(0);
  const neuLaden = useCallback(() => setStand((n) => n + 1), []);

  useEffect(() => {
    let aktuell = true;
    apiGet<Auswahl>(`${basis(gruppeId)}/auswahl`)
      .then((daten) => {
        if (!aktuell) return;
        setGeladen({ gruppeId, daten });
        setLadeFehler('');
      })
      .catch((e) => {
        if (aktuell) setLadeFehler(meldung(e, 'Die Orte konnten nicht geladen werden.'));
      });
    return () => {
      aktuell = false;
    };
  }, [gruppeId, stand]);

  useEffect(() => {
    window.addEventListener('focus', neuLaden);
    return () => window.removeEventListener('focus', neuLaden);
  }, [neuLaden]);

  const verbunden = useMemo(() => {
    if (board.planMapId === null || !auswahl) return null;
    for (const o of auswahl.orte) {
      const k = o.karten.find((m) => m.id === board.planMapId);
      if (k) return { ort: o, karte: k };
    }
    return null;
  }, [board.planMapId, auswahl]);

  const aktion = async (schluessel: string, fn: () => Promise<string>) => {
    if (scharf !== schluessel && schluessel.startsWith('!')) {
      setScharf(schluessel);
      return;
    }
    setScharf(null);
    setLaeuft(true);
    setStatus(null);
    try {
      setStatus({ text: await fn(), fehler: false });
    } catch (e) {
      setStatus({ text: meldung(e, 'Das hat nicht geklappt.'), fehler: true });
    } finally {
      setLaeuft(false);
      neuLaden();
    }
  };

  // Save, then redraw the picture. The plan is saved even when drawing fails.
  const speichern = (ziel: { mapId: number } | { ortId: number; name: string }) => async () => {
    const { karte, ansicht } = await apiPost<{
      karte: KarteInfo;
      ansicht: number | null;
    }>(`${basis(gruppeId)}/speichern`, ziel);
    setModus(null);
    setNeuOrtId(null);
    const entwurf = karte.entwurf ? ' Der Plan ist ein Entwurf; auf der Weltkarte lässt er sich freigeben.' : '';
    try {
      await erneuerePlanbild(karte.id, ansicht);
      return `„${karte.name}“ gespeichert, das Bild auf der Weltkarte ist erneuert.${entwurf}`;
    } catch {
      return `„${karte.name}“ gespeichert. Das Bild ließ sich nicht zeichnen; auf der Weltkarte hilft „Bild erneuern“.${entwurf}`;
    }
  };

  const laden = (k: TischKarte) => async () => {
    const r = await apiPost<{
      szene: { id: number; name: string };
      aktiv: boolean;
    }>(`${basis(gruppeId)}/laden`, {
      mapId: k.id,
      nebelKomplett,
    });
    setModus(null);
    if (isGm) listScenes();
    return r.aktiv
      ? `Neue Szene „${r.szene.name}“ ist aktiv.`
      : `Szene „${r.szene.name}“ ist bereitgelegt; die Spielleitung kann zu ihr wechseln.`;
  };

  const passendeOrte = useMemo(() => {
    if (!auswahl || !modus) return [];
    const s = suche.trim().toLocaleLowerCase('de');
    return auswahl.orte.filter((o) => {
      const passt = !s || o.name.toLocaleLowerCase('de').includes(s) || o.karten.some((k) => k.name.toLocaleLowerCase('de').includes(s));
      if (!passt) return false;
      return modus === 'laden' ? o.karten.some(ladbar) : o.darfPlanAnlegen || o.karten.some((k) => k.darfSpeichern);
    });
  }, [auswahl, modus, suche]);
  // Only the linked place, until a search or "Alle Orte" widens it (and only if it is in the list at all).
  const nurVerbundener = !!verbunden && !alleOrte && !suche.trim() && passendeOrte.some((o) => o.id === verbunden.ort.id);
  const sichtbareOrte = nurVerbundener ? passendeOrte.filter((o) => o.id === verbunden!.ort.id) : passendeOrte;

  // Grouped under their breadcrumb, in list order.
  const gruppen = useMemo(() => {
    const m = new Map<string, TischOrt[]>();
    for (const o of sichtbareOrte) {
      const k = o.pfad.join(' › ');
      m.set(k, [...(m.get(k) ?? []), o]);
    }
    return [...m];
  }, [sichtbareOrte]);

  return (
    <div className="vtt-ortsplaene">
      {/* Players see only this section; the flyout's head already says „Ortspläne“. */}
      {isGm && <strong>Ortspläne</strong>}
      {board.planMapId !== null && (
        <div className="vtt-ortsplan-quelle">
          <span>
            Verbunden mit{' '}
            {verbunden ? (
              <Link to={`/karte/${verbunden.karte.id}`} target="_blank" rel="noopener">
                {verbunden.ort.name} · {verbunden.karte.name}
              </Link>
            ) : (
              'einem Ortsplan, der hier nicht sichtbar ist'
            )}
          </span>
          {verbunden && (
            <span className="vtt-ortsplan-knoepfe">
              {verbunden.karte.darfSpeichern && (
                <button
                  className={`small${scharf === '!sync' ? ' danger' : ''}`}
                  disabled={laeuft}
                  onBlur={() => setScharf(null)}
                  onClick={() => void aktion('!sync', speichern({ mapId: verbunden.karte.id }))}
                  title="Die Karte dieser Szene in den Ortsplan schreiben und sein Bild auf der Weltkarte erneuern"
                >
                  {scharf === '!sync' ? 'Plan überschreiben?' : 'Änderungen übernehmen'}
                </button>
              )}
              <button
                className={`small${scharf === '!neu' ? ' danger' : ''}`}
                disabled={laeuft}
                onBlur={() => setScharf(null)}
                onClick={() =>
                  void aktion('!neu', async () => {
                    await apiPost(`${basis(gruppeId)}/neu-laden`, {});
                    return 'Die Szene ist aus dem Ortsplan neu geladen. Nebel und Marken sind geblieben.';
                  })
                }
                title="Felder, Bilder und Beschriftungen aus dem Ortsplan übernehmen; Nebel und Marken bleiben"
              >
                {scharf === '!neu' ? 'Szene ersetzen?' : 'Neu laden'}
              </button>
            </span>
          )}
        </div>
      )}
      <div className="vtt-tile-picker-row">
        <button
          className={`small${modus === 'laden' ? ' active' : ''}`}
          onClick={() => oeffne('laden')}
          title="Eine Karte von der Weltkarte als neue Szene laden"
        >
          + Aus Ortsplan …
        </button>
        <button
          className={`small${modus === 'speichern' ? ' active' : ''}`}
          onClick={() => oeffne('speichern')}
          title="Die Karte dieser Szene (ohne Marken, Nebel und Messungen) als Ortsplan an einem Ort speichern"
        >
          Als Ortsplan speichern …
        </button>
      </div>
      {status && <p className={status.fehler ? 'vtt-ortsplan-meldung fehler' : 'vtt-ortsplan-meldung'}>{status.text}</p>}
      {laeuft && <p className="muted vtt-ortsplan-meldung">Einen Moment …</p>}
      {modus && (
        <div className="vtt-ortsplan-auswahl">
          <input type="search" value={suche} placeholder="Ort oder Karte suchen …" onChange={(e) => setSuche(e.target.value)} />
          {modus === 'laden' && (
            <label className="vtt-ortsplan-nebel">
              <input type="checkbox" checked={nebelKomplett} onChange={(e) => setNebelKomplett(e.target.checked)} />
              Komplett im Nebel starten
            </label>
          )}
          {modus === 'speichern' && (
            <p className="muted vtt-ortsplan-meldung">
              Ein Ortsplan gehört immer zu einem Ort. Fehlt der Ort noch, muss er zuerst auf der{' '}
              <Link to="/karte" target="_blank" rel="noopener">
                Weltkarte
              </Link>{' '}
              gesetzt werden; danach erscheint er hier in der Liste.
            </p>
          )}
          {ladeFehler && <p className="vtt-ortsplan-meldung fehler">{ladeFehler}</p>}
          {!auswahl && !ladeFehler && <p className="muted">Lade …</p>}
          {nurVerbundener && (
            <button className="small vtt-ortsplan-alle" onClick={() => setAlleOrte(true)}>
              Alle Orte zeigen
            </button>
          )}
          {auswahl && gruppen.length === 0 && (
            <p className="muted">{modus === 'laden' ? 'Keine Orte mit Karten gefunden.' : 'Keine Orte gefunden.'}</p>
          )}
          {gruppen.map(([pfad, orte]) => (
            <section key={pfad}>
              <h4 className="vtt-ortsplan-pfad">{pfad}</h4>
              <ul className="vtt-ortsplan-liste">
                {orte.map((o) => (
                  <li key={o.id}>
                    <div className="vtt-ortsplan-ort" title={typName(o.typ)}>
                      {/* The world map's marker: type glyph in the place's colour. */}
                      <span className="vtt-ortsplan-glyphe" style={{ color: farbeVon(o) }}>
                        <Glyphe k={o.typ} />
                      </span>
                      <span>{o.name}</span>
                    </div>
                    <div className="vtt-ortsplan-karten">
                      {o.karten
                        .filter((k) => (modus === 'laden' ? ladbar(k) : k.darfSpeichern))
                        .map((k) => {
                          const sch = `!ueber-${k.id}`;
                          return modus === 'laden' ? (
                            <button key={k.id} className="small" disabled={laeuft} onClick={() => void aktion(`laden-${k.id}`, laden(k))}>
                              {k.art === 'plan' ? '▦' : '🖼'} {k.name}
                              {k.entwurf ? ' (Entwurf)' : ''}
                            </button>
                          ) : (
                            <button
                              key={k.id}
                              className={`small${scharf === sch ? ' danger' : ''}`}
                              disabled={laeuft}
                              onBlur={() => setScharf(null)}
                              onClick={() => void aktion(sch, speichern({ mapId: k.id }))}
                              title={
                                k.hatPlan
                                  ? 'Diesen Ortsplan mit der Karte dieser Szene überschreiben'
                                  : 'In diesen (noch leeren) Ortsplan speichern'
                              }
                            >
                              {scharf === sch ? `„${k.name}“ überschreiben?` : `▦ ${k.name}`}
                            </button>
                          );
                        })}
                      {modus === 'speichern' &&
                        o.darfPlanAnlegen &&
                        (neuOrtId === o.id ? (
                          <span className="vtt-ortsplan-neu">
                            <input
                              autoFocus
                              value={neuName}
                              maxLength={120}
                              placeholder="Name, z. B. Keller"
                              onChange={(e) => setNeuName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && neuName.trim())
                                  void aktion(
                                    'neu',
                                    speichern({
                                      ortId: o.id,
                                      name: neuName.trim(),
                                    }),
                                  );
                                if (e.key === 'Escape') setNeuOrtId(null);
                              }}
                            />
                            <button
                              className="small"
                              disabled={laeuft || !neuName.trim()}
                              onClick={() =>
                                void aktion(
                                  'neu',
                                  speichern({
                                    ortId: o.id,
                                    name: neuName.trim(),
                                  }),
                                )
                              }
                            >
                              Speichern
                            </button>
                          </span>
                        ) : (
                          <button
                            className="small"
                            onClick={() => {
                              setNeuOrtId(o.id);
                              setNeuName('');
                            }}
                          >
                            + Neuer Plan
                          </button>
                        ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
