// Alle Wortlaute, die im Würfel-Feed erscheinen — an EINER Stelle, damit sie
// sich ändern lassen, ohne die Anzeige-Logik anzufassen. Nur Text hier drin,
// keine Regeln: WANN welcher Ausgang gilt, entscheidet shared/src/dice.ts.
//
// Wo eine Zahl im Satz steckt, ist der Eintrag eine Funktion, die sie
// bekommt — so bleibt auch die Satzstellung frei.

/**
 * Teile einer Formel aus Probe-Namen ("Athletik+FF+2*Akrobatik"): jeder Name
 * würfelt seine eigenen Würfel gegen seinen eigenen Zielwert. Das ist nur
 * Anzeige, das Gesamtergebnis entscheidet die Summe über alle Würfel.
 */
export const PART = {
  ok: 'Im Ziel: die Würfel dieses Teils liegen höchstens beim eigenen Zielwert',
  over: 'Darüber: die Würfel dieses Teils liegen über dem eigenen Zielwert',
};

/** Ausgang einer Probe — die Zeile rechts neben dem Ergebnis. */
export const OUTCOME = {
  /**
   * Mindestens eine bestätigte 20. Bewusst ohne Anzahl: ob einer oder mehrere
   * bestätigt haben, steht ohnehin in den Bestätigungszeilen darunter.
   */
  criticalFailure: 'Krit. Fehlschlag',
  /** Sauber bestanden mit stehengebliebener natürlicher 1. */
  criticalSuccess: 'Krit. Erfolg',
  /** Sauber bestanden. */
  success: 'Erfolg',
  /** Bestanden, aber nur knapp (Spielraum ausgereizt oder unbestätigte 20). */
  narrow: 'Knapper Erfolg',
  /** Nicht bestanden. */
  failure: 'Fehlschlag',
};

/** Bestätigungswürfe unter dem Ergebnis. */
export const CONFIRM = {
  /** Bestätigung verworfen („Ohne") — der Wurf kennt keinen Patzer. */
  skipped: 'keine Bestätigung',
  /** 20 bestätigt (Wurf ≥ 10) → Patzer. */
  confirmed: '· bestätigt (krit. Fehlschlag)',
  /** 20 nicht bestätigt (Wurf < 10) → Wert wird addiert. */
  unconfirmed: (value: number): string => `· nicht bestätigt (+${value})`,
  /** 1 bestätigt (Wurf ≥ 10) → kritischer Erfolg, Wert wirkt trotzdem wie immer. */
  confirmedOne: (value: number): string => `· −${value} · bestätigt (krit. Erfolg)`,
  /** 1 nicht bestätigt (Wurf < 10) → kein kritischer Erfolg, Wert wird trotzdem abgezogen. */
  unconfirmedOne: (value: number): string => `· −${value} · nicht bestätigt`,
  /** Bestätigte 1, aber von einem Gegenstück aufgehoben → kein kritischer Erfolg. */
  cancelledConfirmedOne: (value: number): string => `· −${value} · aufgehoben (kein krit. Erfolg)`,
  /**
   * Von einem Gegenstück aufgehoben. Der Wert wirkt weiter auf die Summe,
   * nur Patzer bzw. kritischer Erfolg entfallen.
   */
  cancelled: '· aufgehoben',
  cancelledConfirmed: '· aufgehoben (kein krit. Fehlschlag)',
};

/** Offene Bestätigungen (nur beim Werfer). */
export const PENDING = {
  roll: 'Bestätigen',
  skip: 'Ohne',
  skipHint: 'Dieser Wurf kennt keine Bestätigung',
  /** 2+ offene Bestätigungen in einem Wurf: EIN Knopfpaar für alle statt je einem pro Würfel. */
  rollAll: 'Bestätigen alle',
  skipAll: 'Ohne alle',
  skipAllHint: 'Dieser Wurf kennt keine Bestätigung',
  /** Hinweis für alle anderen, solange der Werfer noch nicht gewürfelt hat. */
  waiting: (count: number): string =>
    count === 1 ? 'Bestätigung ausstehend …' : `${count} Bestätigungen ausstehend …`,
};

/** Ammunition a roll used up. Only the roller and the GM get to see it. */
export const VERBRAUCH = {
  text: (v: { name: string; rest: number; leer?: true; zurueck?: true }): string =>
    v.leer ? `${v.name}: nichts mehr übrig` : `${v.name}: ${v.zurueck ? 'zurückgelegt, ' : ''}noch ${v.rest}`,
  zurueck: 'Zurücklegen',
  zurueckHint: 'Der Schuss fand nicht statt: das verbrauchte Stück kommt zurück ins Inventar',
};

/** Energy a spell or ability cost. Only the roller and the GM get to see it. */
export const KOSTEN = {
  text: (p: { name: string; voll: number; betrag: number; genommen: number; rest: number }): string =>
    p.genommen < p.betrag
      ? `${p.genommen} von ${p.betrag} ${p.name} abgezogen, mehr war nicht da`
      : p.betrag < p.voll
        ? `${p.voll} ${p.name} eingesetzt, ${p.betrag} abgezogen, noch ${p.rest}`
        : `${p.betrag} ${p.name}, noch ${p.rest}`,
  zurueck: (p: { name: string; rest: number }): string => `${p.name}: erstattet, noch ${p.rest}`,
  erstatten: 'Erstatten',
  zurueckHint: 'Der Zauber oder die Fähigkeit fand nicht statt: die abgezogene Energie kommt zurück',
  betrag: (name: string): string => `Tatsächlich eingesetzt (${name})`,
  betragHint: 'Hier lässt sich der volle Einsatz eintragen, falls mehr oder weniger eingesetzt wurde. Nach einem Fehlschlag wird davon nur die Hälfte abgezogen',
  setzen: 'Setzen',
};

/** Hinweis an Einträgen, die nicht alle sehen. */
export const VISIBILITY = {
  hidden: '🔒 nur für dich',
  gmPlayer: '🔒 SL-Wurf',
};

/** „SL + Spieler": angefragte Probe, die nur ihr beide seht. */
export const REQUEST = {
  /** Beim angefragten Spieler. */
  title: (gmName: string): string => `${gmName} bittet um eine Probe`,
  /** Von der Spielleitung vorgegebener Modifikator — ersetzt den eigenen des Spielers. */
  modifier: (m: number): string => `Modifikator der Spielleitung: ${m > 0 ? '+' : ''}${m}`,
  /** Bei der Spielleitung, solange noch nichts zurückkam. */
  waiting: (charName: string, probe: string): string => `${probe} — warte auf ${charName}…`,
  accept: 'Würfeln',
  decline: 'Ablehnen',
  declineHint: 'Es wird nicht gewürfelt und nichts festgehalten',
  /** Nur ihr beide seht das Ergebnis. */
  note: 'Nur du und die Spielleitung sehen den Wurf.',
  /** Bei der Spielleitung, für eine eigene noch offene Anfrage. */
  cancel: 'Zurückziehen',
  cancelHint: 'Zieht die Anfrage zurück, bevor der Spieler reagiert hat',
  /** Bei der Spielleitung: löst die Anfrage sofort aus, ohne auf die Person zu warten. */
  force: 'Erzwingen',
  forceHint: 'Würfelt sofort für die abwesende Person — der Eintrag ist als erzwungen markiert',
  /** Kopf der Gruppen-Sammelanfrage-Karte, bei der Spielleitung. */
  groupTitle: (label: string): string => `Gruppenprobe: ${label}`,
  /** Dieselbe Karte, bei jedem angefragten Mitglied. */
  groupTitleFor: (gmName: string, label: string): string => `Gruppenprobe von ${gmName}: ${label}`,
  /** Gruppen-Sammelanfrage: deckt sofort auf, was schon da ist, statt weiter zu warten. */
  groupReveal: 'Jetzt auflösen',
  groupRevealHint: 'Deckt die Ergebnisse jetzt auf — wer noch nicht geantwortet hat, fällt aus der Anfrage',
  /** Gruppen-Sammelanfrage: verwirft die ganze Anfrage, auch bereits gewürfelte Ergebnisse. */
  groupCancel: 'Anfrage verwerfen',
  groupCancelHint: 'Verwirft die ganze Sammelanfrage — auch schon eingegangene Ergebnisse werden nicht veröffentlicht',
};

/** Kooperationsprobe-Pool-Karte — für ALLE in der Gruppe sichtbar, nicht nur die Spielleitung. */
export const COOP = {
  title: (initiatorName: string, label: string): string => `Kooperationsprobe von ${initiatorName}: ${label}`,
  join: 'Mitmachen',
  leave: 'Verlassen',
  /** Nur bei der vorschlagenden Person oder der Spielleitung. */
  start: 'Starten',
  startHint: 'Alle Beigetretenen würfeln jetzt gemeinsam',
  cancel: 'Verwerfen',
  cancelHint: 'Verwirft den Pool, ohne dass jemand würfelt',
  empty: 'Noch niemand dabei.',
  /** Gepoolte Verdikt-Zeile über den einzelnen Würfen. */
  verdictProvisional: 'vorläufig …',
  verdictSuccess: (rolledSum: number, targetSum: number): string => `Erfolg (${rolledSum} ≤ ${targetSum})`,
  verdictFailure: (rolledSum: number, targetSum: number): string => `Fehlschlag (${rolledSum} > ${targetSum})`,
  /** Ein bestätigter kritischer Fehlschlag ohne rettenden kritischen Erfolg — entscheidet unabhängig von den Summen. */
  verdictFailureRescueless: 'Fehlschlag (kritischer Fehlschlag, nicht gerettet)',
};

/** Wettstreit-Pool-Karte — dieselbe Karte wie COOP, nur gegeneinander statt gepoolt (siehe computeCompetitiveVerdict). */
export const WETTSTREIT = {
  title: (initiatorName: string, label: string): string => `Wettstreit von ${initiatorName}: ${label}`,
  join: 'Mitmachen',
  leave: 'Verlassen',
  /** Nur bei der vorschlagenden Person oder der Spielleitung. */
  start: 'Starten',
  startHint: 'Alle Beigetretenen treten jetzt gegeneinander an',
  cancel: 'Verwerfen',
  cancelHint: 'Verwirft den Wettstreit, ohne dass jemand würfelt',
  empty: 'Noch niemand dabei.',
  /** Gewinner-Zeile über den einzelnen Würfen. */
  verdictProvisional: 'vorläufig …',
  winner: (name: string): string => `Gewinnt: ${name}`,
  /** Echter Gleichstand in der Gewinner-Stufe/im Gewinner-Margin — siehe computeCompetitiveVerdict. */
  tie: (names: string): string => `Unentschieden: ${names}`,
};

/**
 * Drei gleiche Würfel in einer 3-W20-Probe (siehe detectTripleEvent,
 * shared/src/dice.ts) — rein kosmetisch, ändert nichts am Ergebnis.
 */
export const TRIPLE = {
  luck: { title: 'Die Fäden fügen sich' },
  abyss: { title: 'Der Abgrund grinst' },
  nameless: { title: 'Der Namenlose lächelt wohlwollend' },
};

/**
 * „/i" — der große Wurf: die Ansage an den ganzen Tisch.
 *
 * Wie alles andere hier reiner Text. WANN eine Vorstellung läuft und was in ihr
 * passiert, entscheidet shared/src/diceCinematic.ts.
 */
export const WICHTIG = {
  /**
   * Einmaliger Hinweis beim ersten „/i" — danach nie wieder. Die Spielleitung
   * soll einmal erfahren, dass der Sichtbarkeits-Schalter hier übergangen wird,
   * statt sich später zu wundern, warum er nichts bewirkt hat.
   */
  hinweisSichtbarkeit:
    'Ein großer Wurf ist immer öffentlich — „Verdeckt" und „SL+Spieler" gelten dafür nicht. Alle am Tisch sehen die Würfel fallen.',
  /** Ein Spieler hat „/i" versucht. Der Server lehnt es ohnehin ab; das hier erspart nur den Weg dorthin. */
  nurSl: '„/i" ist der Spielleitung vorbehalten.',
  /** Kein gültiger Würfelausdruck hinter „/i". */
  keinAusdruck: (eingabe: string): string => `„${eingabe}" ist kein gültiger Würfelausdruck (z. B. 2w6+5).`,
  /** Beschriftung des Overlays für Vorleseprogramme — es zeigt selbst keinen Text. */
  overlayLabel: (name: string): string => `Großer Wurf von ${name}`,
  /** Kleiner Hinweis in der Ecke, sobald die Würfel liegen. */
  ueberspringen: 'Esc oder Klick überspringt',
  /** prefers-reduced-motion: Kopfzeile der Ergebniskarte statt der Animation. */
  karteTitel: 'Großer Wurf',
};
