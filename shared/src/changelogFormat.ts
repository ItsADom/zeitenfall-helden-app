// Types and rendering helpers of the changelog, without its texts (changelog.ts):
// safe to import from the client.

// Kategorisierte Änderungen, ohne Datum/Titel/Version: die Bausteine, die
// sowohl ein ganzer Eintrag als auch (bei mehreren gebündelten Funktionen,
// siehe `features` unten) ein einzelner Funktionsblock trägt.
export interface ChangelogBullets {
  // Leere oder fehlende Gruppen werden nicht angezeigt.
  added?: string[]; // „Neue Funktionen"
  changed?: string[]; // „Änderungen"
  fixed?: string[]; // „Bugfixes"
  // Spielleiter/Verwaltung-exklusiv: steht IMMER als letzte Gruppe, nach
  // added/changed/fixed, unabhängig davon, ob der Punkt inhaltlich eine neue
  // Funktion, eine Änderung oder ein Bugfix ist: die Zielgruppe zählt hier
  // mehr als die Art der Änderung. Einträge behalten trotzdem ihr „(Spielleiter)"-
  // oder „(Verwaltung)"-Präfix, weil das die zwei Rollen innerhalb der Gruppe
  // unterscheidet (siehe CLAUDE.md).
  admin?: string[]; // „Spielleiter & Verwaltung"
  // Ungegliederte Liste: für die Bestandseinträge (Alpha & frühe Versionen),
  // die bewusst NICHT nachträglich in die Kategorien einsortiert werden. Neue
  // Einträge nutzen stattdessen added/changed/fixed.
  changes?: string[];
}

// Ein einzelner Funktionsblock innerhalb eines Eintrags, der mehrere große,
// unabhängig voneinander gebaute Funktionen im selben Release bündelt (siehe
// `ChangelogEntry.features`), trägt eigene kategorisierte Abschnitte, damit
// z. B. Wiki- und Würfel-Punkte nicht in derselben „Neue Funktionen"-Liste
// verschwimmen.
export interface ChangelogFeature extends ChangelogBullets {
  title: string;
}

export interface ChangelogEntry extends ChangelogBullets {
  date: string; // ISO, z. B. '2026-08-08'
  version?: string; // optional, erst bei echten Releases
  title: string;
  /** Releases the "What's new" panel of that name together with this entry (server/src/neuigkeiten.ts). */
  tour?: string;
  /**
   * Nur gesetzt, wenn dieser Eintrag mehrere große, unabhängig entstandene
   * Funktionen bündelt, die zufällig im selben Release landen (z. B. zwei
   * fertige Features, die zusammen ausgeliefert werden). Eine gemeinsame
   * Gruppen-Überschrift wie „Neue Funktionen" reicht dann nicht, um die
   * Leser nicht durcheinanderzubringen: jeder Block bekommt eine eigene,
   * deutlich abgesetzte Überschrift samt eigener added/changed/fixed/admin.
   * Schließt die Felder aus `ChangelogBullets` auf Eintrags-Ebene NICHT aus,
   * aber die Anzeige nutzt bei vorhandenem `features` nur die Blöcke darin;
   * für den Normalfall (eine Funktion pro Eintrag) bleibt es bei den flachen
   * Feldern oben.
   */
  features?: ChangelogFeature[];
}

// Ein anzuzeigender Abschnitt eines Eintrags. `label` ist leer für die
// ungegliederten Bestandseinträge (dann ohne Überschrift gerendert).
export interface ChangelogGroup {
  label: string;
  items: string[];
}

// Reihenfolge und Überschriften der kategorisierten Abschnitte. Eine Stelle für
// Client-Anzeige UND Discord-Spiegel.
const CHANGELOG_GROUP_ORDER: { key: 'added' | 'changed' | 'fixed' | 'admin'; label: string }[] = [
  { key: 'added', label: 'Neue Funktionen' },
  { key: 'changed', label: 'Änderungen' },
  { key: 'fixed', label: 'Bugfixes' },
  // Zuletzt, nicht nach Art sortiert: siehe Kommentar an `admin` in ChangelogEntry.
  { key: 'admin', label: 'Spielleiter & Verwaltung' },
];

// Liefert die anzuzeigenden Abschnitte EINES Bausteins (ganzer Eintrag ohne
// `features`, oder ein einzelner Funktionsblock daraus): entweder die
// kategorisierten (nicht-leeren) Gruppen in fester Reihenfolge oder (für
// Bestandseinträge) eine einzige unbeschriftete Gruppe aus `changes`.
export function changelogGroups(e: ChangelogBullets): ChangelogGroup[] {
  const grouped = CHANGELOG_GROUP_ORDER.map(({ key, label }) => ({ label, items: e[key] ?? [] })).filter(
    (g) => g.items.length > 0,
  );
  if (grouped.length > 0) return grouped;
  return e.changes && e.changes.length > 0 ? [{ label: '', items: e.changes }] : [];
}

// --- Text für Discord ---
//
// Die App zeigt einen Eintrag schlicht, wie er getippt ist. Der Discord-Spiegel
// (server/src/discord.ts) postet denselben Text dagegen als Markdown, wo `*`, `_`,
// `~`, `|` und Backticks Formatierung sind: „2*Athletik" und weiter hinten
// „2*Akrobatik" setzten den Text dazwischen kursiv. discordMarkdown() maskiert diese
// Zeichen mit einem Backslash, damit sie literal erscheinen. Mehr nicht: Formeln
// werden nicht hervorgehoben, sie stehen so da, wie sie im Eintrag stehen.
const MD_SONDERZEICHEN = /[\\*_~|`]/g;

export function discordMarkdown(text: string): string {
  return text.replace(MD_SONDERZEICHEN, '\\$&');
}

// Bekannter Fehler: wird auf der Changelog-Seite als eigener Abschnitt
// gezeigt (unter „Demnächst", über der Historie). Rein informativ für Spieler;
// wird NICHT nach Discord gespiegelt (der Server liest nur CHANGELOG).
export interface KnownBug {
  title: string; // knappe Überschrift, z. B. „Porträt lädt nicht"
  description?: string; // optional: ein, zwei Sätze zum Problem
  workaround?: string; // optional: „So kommst du vorerst weiter"
  status?: string; // optional: kurzer Stand, z. B. „in Arbeit", „bekannt"
}

/** GET /api/changelog; with ?neueste=1 only the latest entry and nothing else. */
export interface ChangelogAntwort {
  eintraege: ChangelogEntry[];
  demnaechst: string[];
  bekannteFehler: KnownBug[];
}
