// The "What's new" panel: a few highlights with pictures, shown once per account
// after a big release and reopenable from the changelog page.
//
// Texts and pictures (server/data/neuigkeiten, retaken with bilder.mjs there)
// stay private until the changelog entry that names the tour gets its version,
// the same rule as for the entry itself. To look at it before that, start the
// server with HELDEN_NEUIGKEITEN_ENTWURF=1 (`npm run showcase` does).
//
// A new big release: replace FOLIEN and the pictures, give TOUR a new name and
// put it into the changelog entry as `tour`. Small releases leave all of it alone.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChangelogEntry, NeuigkeitenAntwort, NeuigkeitFolie } from 'shared';
import { CHANGELOG, veroeffentlichteEintraege } from 'shared/src/changelog.js';
import { db } from './db.js';

/** Remembered per account once seen, so it must never be used again for other slides. */
export const TOUR = 'weltkarte-kalender';

const BILDER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'neuigkeiten');

type NurSl = { sl?: true };
type Folie = Omit<NeuigkeitFolie, 'liste'> & NurSl & { liste?: ({ titel: string; text: string } & NurSl)[] };

const FOLIEN: Folie[] = [
  {
    bild: 'karte',
    titel: 'Eine Weltkarte für jede Gruppe',
    text: 'Orte, Gerüchte und Bekanntschaften sammelt die ganze Gruppe gemeinsam auf einer Karte. Was die Spielleitung aufdeckt, erscheint dort sofort, und der Reiserechner sagt, wie lange der Weg dauert.',
    knopf: { text: 'Zur Karte', ziel: 'karte' },
  },
  {
    bild: 'kalender',
    titel: 'Der Kalender erzählt mit',
    text: 'Jede Gruppe hat ihr eigenes Datum, und reihum würfelt ein Charakter das Wetter des Tages. Einträge halten fest, was wann geschehen ist, und Reisen ziehen sich als farbiges Band vom Aufbruch bis zur Ankunft.',
    knopf: { text: 'Zum Kalender', ziel: 'kalender' },
  },
  {
    bild: 'koerper',
    titel: 'Jede Narbe hat ihren Platz',
    text: 'Der neue Reiter „Körper“ zeigt, wo Wunden, Narben und Tätowierungen sitzen und woher sie stammen. Die Wundzähler in der Seitenleiste und am Tisch zählen dort mit.',
    knopf: { text: 'Zum Körper', ziel: 'koerper' },
  },
  {
    bild: 'geheim',
    titel: 'Gegenstände mit Geheimnissen',
    text: 'Manche Fundstücke geben erst nach und nach preis, was in ihnen steckt. Ein „???“ im Gegenstand deutet an, dass es noch etwas zu entdecken gibt.',
    knopf: { text: 'Zur Ausrüstung', ziel: 'ausruestung' },
  },
  {
    bild: 'suche',
    titel: 'Wo war noch gleich der Heiltrank?',
    text: 'Die Lupe in der Kopfleiste oder Strg+K durchsucht auf jeder Seite das eigene Inventar und das der Gruppe. Ein Treffer lässt sich direkt öffnen und bearbeiten.',
    knopf: { text: 'Ausprobieren', ziel: 'suche' },
  },
  {
    bild: 'abzug',
    titel: 'Pfeile und Energie zählen von selbst mit',
    text: 'Auf Wunsch verbraucht ein Schuss die Munition und ein Zauber oder eine Fähigkeit die Energie gleich beim Würfeln. Beides ist zunächst aus und wird in den Einstellungen eingeschaltet. Ein Knopf unter dem Wurf macht den Abzug rückgängig.',
    knopf: { text: 'Zur Einstellung', ziel: 'abzug' },
  },
  {
    sl: true,
    marke: 'Spielleitung',
    bild: 'sl-karte',
    titel: 'Die Karte hinter der Karte',
    text: 'Die Spielleitung sieht alle Orte und Gebiete und legt je Gruppe fest, was davon bekannt ist. Gebiete lassen sich auch nur als Umriss zeigen, schraffiert und ohne Namen.',
    knopf: { text: 'Zur Karte', ziel: 'karte' },
  },
  {
    sl: true,
    marke: 'Spielleitung',
    bild: 'sl-geheim',
    titel: 'Geheimnisse Stück für Stück aufdecken',
    text: 'Im Dialog eines Gegenstands lassen sich beliebig viele geheime Texte hinterlegen und einzeln aufdecken. Für jeden Text wird festgelegt, ob ein „???“ auf ihn hinweist.',
    knopf: { text: 'Zur Gruppenübersicht', ziel: 'uebersicht' },
  },
  {
    titel: 'Das ist jetzt anders',
    knopf: { text: 'Alle Änderungen', ziel: 'changelog' },
    liste: [
      { titel: '„Bearbeiten“ nur noch, wo es nötig ist', text: 'Der Knopf steht auf Heldenbrief, Talente, Sprachen und eigenen Reitern. Alles andere lässt sich jederzeit ändern.' },
      { titel: 'Zauber und Fähigkeiten', text: 'Angelegt und bearbeitet wird direkt in den beiden Reitern. Die eigene Verwaltungsseite entfällt.' },
      { titel: 'Vorteile & Nachteile', text: 'Ein fester Reiter, dessen Einträge Boni geben können. Übrige alte Tabellen stehen unter „Vorteile (alt)“.' },
      { titel: 'Wunden', text: 'Die Zähler gehören zum Reiter „Körper“. Beim Verringern wird gefragt, welche Wunden verheilt sind.' },
      { titel: 'Änderungen erscheinen sofort', text: 'Neuladen ist nicht mehr nötig, auch wenn mehrere Personen gleichzeitig am selben Bogen arbeiten.' },
      { titel: 'Dialoge fragen nach', text: 'Ein Klick daneben oder Escape verwirft Eingaben nicht mehr ohne Rückfrage.' },
      { sl: true, titel: '„Neuer Spieltag“ heißt „Neuer Tag“', text: 'Bei festen Gruppen rückt der Knopf der Spielleitung zusätzlich den Kalender einen Tag weiter.' },
    ],
  },
  // Out again once companions are released (docs/concepts/companions.md, "Postponed to 1.1").
  {
    marke: 'Demnächst',
    bild: 'begleiter',
    titel: 'Begleiter mit eigenem Bogen',
    text: 'Ob Wolf, Vertrauter oder Knappe: Als Nächstes sind Begleiter an der Reihe, mit eigenen Werten, Talenten, Gegenständen und Wunden. Am Virtuellen Tisch bekommen sie eine eigene Marke und einen Platz in der Initiative.',
  },
  // A draft, not the app (docs/concepts/perk-picker-mockup); the GM hasn't reviewed the perks yet.
  {
    marke: 'Demnächst',
    bild: 'perks',
    titel: 'Perks für außergewöhnliche Werte',
    text: 'In Planung ist eine Auswahl der 20+ Perks: Hohe Attribute öffnen eigene Bäume, und jeder Punkt über 20 lässt sich dort einsetzen. Das Bild zeigt einen Entwurf. Namen, Wirkungen und Zahlen sind Beispiele und können sich noch ändern.',
  },
];

const entwurf = () => /^(1|true)$/i.test(process.env.HELDEN_NEUIGKEITEN_ENTWURF ?? '');

/** Released once ANY released entry names the tour, so a later small release doesn't end it. */
export const tourFrei = (eintraege: readonly ChangelogEntry[] = CHANGELOG): boolean =>
  entwurf() || veroeffentlichteEintraege(eintraege).some((e) => e.tour === TOUR);

/** What this reader gets; a GM slide is not sent to anyone else. */
export function folienFuer(istSl: boolean, frei = tourFrei()): NeuigkeitFolie[] {
  if (!frei) return [];
  const sichtbar = (x: NurSl) => istSl || !x.sl;
  const ohne = <T extends NurSl>({ sl: _sl, ...rest }: T) => rest;
  return FOLIEN.filter(sichtbar).map(({ liste, ...f }) => ({ ...ohne(f), ...(liste && { liste: liste.filter(sichtbar).map(ohne) }) }));
}

export function ladeNeuigkeiten(nutzer: { id: number; isGm: boolean }): NeuigkeitenAntwort {
  const z = db.prepare('SELECT neuigkeiten_gesehen AS tour FROM users WHERE id = ?').get(nutzer.id) as { tour: string } | undefined;
  return { gesehen: z?.tour === TOUR, folien: folienFuer(nutzer.isGm) };
}

/** Also for a new account: to someone who never knew the old app, nothing here is new. */
export function merkeNeuigkeitenGesehen(nutzerId: number): void {
  if (tourFrei()) db.prepare('UPDATE users SET neuigkeiten_gesehen = ? WHERE id = ?').run(TOUR, nutzerId);
}

/** The picture's file, only if one of this reader's slides shows it. */
export function neuigkeitBild(name: string, istSl: boolean): string | null {
  const m = /^([a-z-]+)-(?:hell|dunkel)$/.exec(name);
  return m && folienFuer(istSl).some((f) => f.bild === m[1]) ? path.join(BILDER, `${name}.webp`) : null;
}
