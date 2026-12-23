// Kuratiertes Änderungsprotokoll: bewusst knapp halten.
// Nicht jede Kleinigkeit eintragen; lieber wenige, aussagekräftige Einträge.
// Der erste Eintrag ist die Alpha-Grundausgabe (0.1.0), der Stand, den die
// ersten Spieler zu sehen bekommen. Alles Spätere wird als echte Änderung
// relativ dazu eingetragen. Bei der ersten stabilen Ausgabe `version: '1.0.0'`.
//
// Liegt bewusst in `shared`, nicht mehr im Client: die Changelog-Seite rendert
// es UND der Server spiegelt neue Einträge nach Discord (siehe server/discord.ts).

// Typen und Darstellung stehen in changelogFormat.ts, hier nur die Texte: der
// Client darf diese Datei nicht einbinden, sonst stünden die Entwürfe (Einträge
// ohne `version`) lesbar in seinem öffentlich abrufbaren Skript. Er bekommt die
// veröffentlichten Einträge über GET /api/changelog.
import type { ChangelogEntry, KnownBug } from './changelogFormat.js';

// Bekannte, noch offene Fehler. Leeren, wenn nichts ansteht, dann wird der
// Abschnitt gar nicht erst gezeigt. Behobenes hier entfernen (die Behebung
// gehört, falls spürbar, in einen CHANGELOG-Eintrag).
//
// ┌── VORLAGE für einen bekannten Fehler (kopieren, einfügen, ausfüllen) ──────┐
// │
//   {
//     title: 'Kurze Überschrift, z. B. „Porträt lädt nicht"',
//     description: 'Ein, zwei Sätze zum Problem.',   // optional
//     workaround: 'So kommst du vorerst weiter.',     // optional
//     status: 'in Arbeit',                            // optional, z. B. „in Arbeit", „bekannt"
//   },
// │
// └───────────────────────────────────────────────────────────────────────────┘
//
// Hinweise:
//   • Nur `title` ist Pflicht; die übrigen Felder weglassen, wenn nichts dazu zu
//     sagen ist (fehlende werden einfach nicht gezeigt).
//   • Spieler-Sicht, sachlich und knapp; kein Fehler-Tracker.
//   • Wird NICHT nach Discord gespiegelt (der Server liest nur CHANGELOG).
export const KNOWN_BUGS: KnownBug[] = [];

// Vorschau auf Geplantes: wird auf der Changelog-Seite immer ganz oben als
// eigener Abschnitt gezeigt (ohne Version/Datum). Leeren, wenn nichts ansteht.
export const COMING_SOON: string[] = [];

// Neueste Einträge zuerst: neuen Eintrag also OBEN in die Liste einfügen.
//
// ┌── VORLAGE für einen neuen Eintrag (kopieren, einfügen, ausfüllen) ─────────┐
// │
//   {
//     date: '2026-08-20',          // ISO-Datum JJJJ-MM-TT
//     version: '0.4',              // weglassen, solange es kein echtes Release ist
//     title: 'Kurzer, sprechender Titel',
//     // ERINNERUNG: der Titel wird oft früh vergeben, während der Eintrag noch
//     // wächst, und bleibt dann leicht an der ERSTEN Sache hängen, die reinkam,
//     // statt an dem, was beim Release tatsächlich das Schwergewicht ist (siehe
//     // 0.5 „Event-Gruppen", benannt nach einem Nebenpunkt neben dem eigentlichen
//     // Kern Geld-Umbau). Beim Versionieren (Version setzen) den Titel deshalb
//     // NOCHMAL gegenlesen und ggf. auf den größten Punkt umbenennen.
//     // Nur die passenden Abschnitte ausfüllen: leere/fehlende werden NICHT
//     // gezeigt. Reihenfolge in der Anzeige ist immer: Neue Funktionen,
//     // Änderungen, Bugfixes, Spielleiter & Verwaltung (egal, wie sie hier stehen).
//     added: [                     // → „Neue Funktionen"
//       'Ein neuer, spürbarer Funktionsumfang in einem Satz.',
//     ],
//     changed: [                   // → „Änderungen" (Umbenennungen, Umzüge, Verhalten)
//       'Was sich gegenüber vorher anders anfühlt.',
//     ],
//     fixed: [                     // → „Bugfixes"
//       'Welches Problem jetzt behoben ist.',
//     ],
//     admin: [                     // → „Spielleiter & Verwaltung": NUR Spielleiter-/
//       // Verwaltungs-exklusives landet hier, unabhängig davon, ob es inhaltlich
//       // neu/geändert/behoben ist. Präfix „(Spielleiter)"/„(Verwaltung)" bleibt
//       // trotzdem am Punkt, um die zwei Rollen zu unterscheiden.
//       '(Spielleiter) Was sich nur in der Spielleiter-Ansicht ändert.',
//     ],
//   },
// │
// └───────────────────────────────────────────────────────────────────────────┘
//
// Hinweise:
//   • Keine Punkte in jeglichen Kategorien außer `added` nötig zu Features, die User sowieso noch nie gesehen haben (wichtig bei generell neuen Features).
//   • Spieler-Sicht, knapp halten: wenige, aussagekräftige Punkte statt Commit-Log.
//   • Datum und Version bleiben standardmäßig leer bis zum Release.
//   • `changes: [...]` (flache Liste ohne Überschriften) gibt es weiterhin, ist
//     aber nur für die Bestandseinträge gedacht; neue Einträge nutzen die vier
//     Abschnitte oben.
//   • Bündelt ein Release ausnahmsweise zwei GROSSE, unabhängig entstandene
//     Funktionen (z. B. zwei fertige Features, die zufällig zusammen
//     ausgeliefert werden) statt `added`/`changed`/`fixed`/`admin` oben
//     stattdessen `features: [{ title: 'Erste Funktion', added: [...], ... },
//     { title: 'Zweite Funktion', ... }]`, jeder Block bekommt eine eigene,
//     deutlich abgesetzte Überschrift. Der Normalfall (eine Funktion pro
//     Eintrag) bleibt bei den vier flachen Abschnitten.
//   • Der Text steht schlicht im Eintrag (die App zeigt ihn wie getippt). Der
//     Discord-Spiegel maskiert `*`, `_`, `~`, `|` und Backticks (discordMarkdown),
//     damit etwa „2*Athletik" nicht den Text bis zum nächsten Sternchen kursiv
//     setzt. Formeln erscheinen dort ohne Hervorhebung, wie getippt.
//   • Der Discord-Spiegel postet automatisch jeden Eintrag, der NEUER ist als der
//     zuletzt gepostete (per Version/Datum+Titel erkannt), also einfach oben
//     einfügen und beim nächsten Serverstart geht er raus.
export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    date: '2026-11-17',
    title: 'Das Ende des Wegs, der Beginn der Reise',
    features: [
      {
        title: 'Weltkarte',
        added: [
          'Neue Seite „Karte“ in der Kopfleiste: eine zoombare Weltkarte, auf der jede Gruppe ihr eigenes Wissen über die Welt sammelt. Was eine Gruppe verändert, etwa ein erobertes Gebiet oder ein zerstörtes Dorf, ändert sich nur auf ihrer Karte.',
          'Orte lassen sich mit einem Typ (z. B. Stadt, Gasthaus, Ruine) auf die Karte setzen, umbenennen und verschieben. Zu jedem Ort gehören Einträge mit Thema, etwa über eine Person, Handel, Gerüchte oder Gefahren.',
          'Orte und Einträge einer Gruppe sind ein gemeinsames Notizbuch: Alle Mitglieder sehen und bearbeiten sie, andere Gruppen sehen davon nichts. Was die Spielleitung aufdeckt, erscheint dort sofort, gegebenenfalls unter dem Namen, unter dem die Gruppe den Ort kennt. Bei Charakteren in mehreren Gruppen wird die Gruppe oben in der Seitenleiste gewählt.',
          'Suche und Filter nach Ortstyp, Thema der Einträge und Herkunft. Bei vielen Einträgen hat ein Ort zusätzlich eine eigene Suche.',
          'Reiserechner: Eine Route aus Wegpunkten wird in Etappen mit eigener Reiseart, eigenem Tempo, Reisestunden pro Tag und Gelände aufgeteilt, auf Wunsch mit Rasttagen. Ergebnis sind Strecke, Stunden in Bewegung und Reisetage. Strecken lassen sich auch von Hand eintragen. Die letzte Route jeder Karte bleibt im Browser gespeichert.',
          'Gebiete und Linien: Ebenen wie Reviere, Reiche, Grenzen oder Wege haben eine Legende in der Seitenleiste und lassen sich ein- und ausblenden. Ein Klick auf einen Legendeneintrag hebt dessen Gebiete hervor. Gebiete, von denen nur der Umriss bekannt ist, erscheinen schraffiert und ohne Namen.',
          'Mehrere Karten: Die Kartenauswahl in der Werkzeugleiste wechselt zwischen Kontinenten, Ebenen oder anderen Welten. Auch ein Ort kann eigene Karten haben, etwa einen Stadtplan oder die Stockwerke eines Gebäudes, auf denen sich wieder Orte setzen lassen. Gruppen können eigene Karten anlegen, die nur sie sehen.',
          'Ortspläne: Eine Szene am Virtuellen Tisch lässt sich als Plan an einem Ort speichern und erscheint dann auf der Weltkarte. Umgekehrt wird ein Plan zur neuen Szene. Verborgenes bleibt dabei verborgen. Für Spielende gibt es dafür das neue Tisch-Recht „Ortspläne“.',
          'Man berichet von einem seltsamen Krieger, der mit einem Otterwesen durch die Lande reist.',
        ],
        admin: [
          '(Spielleiter) Die Spielleitung lädt das Kartenbild hoch und setzt eigene Orte und Einträge, die zunächst nur für sie sichtbar sind. Beides lässt sich einzeln für bestimmte Gruppen oder für alle aufdecken, ein Ort auf Wunsch je Gruppe unter einem eigenen Namen. Die Notizen aller Gruppen sind für die Spielleitung einsehbar.',
          '(Spielleiter) Die Auswahl „Gruppe im Blick“ hebt hervor, was eine Gruppe kennt: Unbekannte Orte erscheinen blass auf der Karte und am Ende der Liste. Die Einträge eines Ortes stehen in drei Gruppen: bekannt, noch unbekannt (blass) und aus anderen Zeitlinien (zugeklappt). Kennt die Gruppe einen Ort unter eigenem Namen, steht dieser Name vorn und der echte darunter. Neue Orte und Einträge sind dann gleich für diese Gruppe aufgedeckt. Farbige Punkte an jedem Eintrag zeigen, welche Gruppen ihn sehen.',
          '(Spielleiter) Orte und Notizen von Gruppen lassen sich übernehmen: Ein Gruppenort wird mit einem Ort der Spielleitung zusammengeführt (Notizen und Karten ziehen mit um, die Gruppe kennt den Ort weiter unter ihrem Namen) oder selbst zum Ort der Spielleitung. Eine Gruppennotiz wird, auf Wunsch umformuliert, zu Wissen der Spielleitung und lässt sich dann weiteren Gruppen aufdecken. Übernommenes kann die Gruppe danach nicht mehr bearbeiten.',
          '(Spielleiter) Weitere Karten wie Kontinente oder Ebenen werden in der Kartenauswahl angelegt, sortiert und gelöscht. Sie sind sofort für alle Gruppen sichtbar, ihre Orte wie gewohnt erst nach dem Aufdecken. Karten an Orten sind dagegen zunächst Entwürfe, bis sie freigegeben werden. Der Maßstab wird einmalig über eine gemessene Strecke mit bekannter Länge festgelegt.',
          '(Spielleiter) Gebiete und Linien werden am Rechner gezeichnet: Eine Fläche entsteht Punkt für Punkt und schließt sich mit einem Klick auf den Startpunkt. Ecken rasten an benachbarten Gebieten ein und bleiben mit ihnen verbunden, sodass eine gemeinsame Grenze beim Verschieben auf beiden Seiten mitzieht. Im Zeichenmodus ist eine Übersicht der Tastenkürzel eingeblendet.',
          '(Spielleiter) Im Modus „Bearbeiten“ lassen sich Ecken verschieben, einfügen und löschen. Je Gebiet werden Name und Legendeneintrag (vorhanden oder neu) festgelegt sowie für jede Gruppe, ob sie das Gebiet nicht kennt, nur seinen Umriss oder alles. Legende und Ebene lassen sich dort umbenennen, umfärben, sortieren und löschen. Ein Rechtsklick auf ein Gebiet öffnet dessen Angaben auch ohne diesen Modus.',
          '(Spielleiter) Ebenen lassen sich auf bestimmte Gruppen begrenzen: Mit „Gruppe im Blick“ blendet „Ausblenden“ eine Ebene für diese Gruppe aus, unter „weitere Ebenen“ lässt sie sich wieder hinzufügen. Ohne Gruppe im Blick legt „Gilt für …“ im Modus „Bearbeiten“ alle Gruppen auf einmal fest.',
          '(Spielleiter) Zeitlinien: Mit „Gruppe im Blick“ zeigt die Karte die Welt dieser Gruppe, erkennbar am Rahmen in der Gruppenfarbe. Änderungen an Orten (Typ, Name, Lage) und Gebieten gelten dann nur für diese Gruppe, und Gebiete lassen sich auch nur für sie anlegen. Einträge der Spielleitung lassen sich für eine Gruppe als „gilt nicht mehr“ markieren; nach einer Typänderung schlägt eine Liste die betroffenen Einträge vor. Ohne Gruppe im Blick zeigt jeder Ort und jedes Gebiet, wo welche Gruppe abweicht, mit „↺ Kanon“ als Weg zurück.',
        ],
      },
      {
        title: 'Kalender',
        added: [
          'Neue Seite „Kalender“ in der Kopfleiste: Jede Gruppe hat ihr eigenes heutiges Datum nach der Zwölfgöttlichen Zeitrechnung (Monate Januar bis Dezember, das Jahr beginnt im Juli, die fünf Namenlosen Tage stehen außerhalb der Woche).',
          'Jeden Tag würfelt reihum ein anderer Charakter der Gruppe das Wetter (W20, je höher desto besser). Bei einer 1 oder 20 folgt ein zweiter Wurf, der daneben vermerkt wird. Der Wurf erscheint im Chat und bleibt am Tag stehen.',
          'Zu jedem Tag lassen sich Einträge schreiben, auf Wunsch mit einer Uhrzeit versehen und mit einem bekannten Ort der Weltkarte verknüpft. Einträge anderer Gruppenmitglieder lassen sich um Anmerkungen ergänzen.',
          'Reisen erscheinen im Kalender als farbiges Band vom Aufbruch bis zur Ankunft. Sie lassen sich mit „In den Kalender…“ aus dem Reiserechner übernehmen oder direkt im Kalender anlegen. Alle Mitglieder der Gruppe können eine Reise verlängern, vorzeitig enden lassen oder löschen. Das heutige Datum bleibt davon unberührt.',
        ],
        admin: [
          '(Spielleiter) „Neuer Spieltag“ heißt bei festen Gruppen jetzt „Neuer Tag“ und rückt zusätzlich den Kalender einen Tag weiter und ruft den nächsten Wettermacher auf. Auf der Kalenderseite gibt es denselben Knopf.',
          '(Spielleiter) „Datum setzen“ springt auf ein beliebiges Datum. Ein Sprung nach vorn setzt Schicksalspunkte und Training einmal zurück, ein Sprung zurück gilt als Korrektur und ändert nichts weiter.',
          '(Spielleiter) Je Gruppe einstellbar: Jahreszählung, Beinamen der Monate und die Reihenfolge der Wettermacher. Fehlt jemand, würfelt die Spielleitung stellvertretend; Würfe lassen sich korrigieren. Einträge und Reisen der Spielleitung können nur für sie sichtbar sein.',
        ],
      },
      {
        title: 'Bildergalerie für Häuser',
        added: [
          'Jedes Haus im Gruppeninventar hat eine eigene Bildergalerie, etwa für Grundrisse und Referenzfotos. Sie öffnet sich über „Galerie“ neben „Häuser verwalten“; das Haus wird im Dialog gewählt. Hochladen, ansehen, umbenennen und löschen können alle Gruppenmitglieder.',
          'Ein Klick auf ein Bild öffnet die Großansicht mit Vor- und Zurück-Wechsel (Pfeiltasten oder Knöpfe), Zoom (Mausrad, Fingergeste oder Knöpfe) und Verschieben.',
          'In der Großansicht legt „Auf den Tisch legen“ eine Kopie des Bildes auf die aktuelle Szene des Virtuellen Tisches, wo es sich wie jedes andere Tischbild verschieben und skalieren lässt. Wer Bilder auf dem Tisch ablegen darf, richtet sich nach den Tisch-Rechten. Die Spielleitung kann das Bild verborgen ablegen.',
        ],
      },
      {
        title: 'Häuser und Räume bei Gegenständen',
        changed: [
          'Haus und Raum eines Gegenstands im Gruppeninventar werden jetzt aus einer Liste gewählt statt frei getippt. Über „+ Neues Haus…“ und „+ Neuer Raum…“ lassen sich neue Einträge direkt im Dialog anlegen. Ein getippter Name, der einem vorhandenen bis auf Groß- und Kleinschreibung gleicht, wird auf den vorhandenen gesetzt.',
          'Bisher nur an Gegenständen getippte Häuser und Räume erscheinen automatisch auch unter „Häuser verwalten“.',
          'Das Gruppeninventar hat keinen eigenen Bearbeiten-Schalter mehr: „+ Behälter“ und „+ Gegenstand“ stehen immer bereit.',
        ],
      },
      {
        title: 'Geheime Texte bei Gegenständen',
        added: [
          'Gegenstände können geheime Texte der Spielleitung tragen, die nach und nach aufgedeckt werden. Aufgedeckte Texte stehen unter der Notiz, die wie bisher frei bearbeitbar bleibt. Ein „???“ an dieser Stelle deutet an, dass es noch etwas herauszufinden gibt.',
        ],
        fixed: [
          'Wird ein Gegenstand mit verdeckten Werten dupliziert oder ein Stück vom Stapel verwendet, behält die Kopie jetzt ihre verdeckten Boni, Rüstungs-, Haltbarkeits- und Waffenwerte. Bisher gingen sie dabei verloren.',
        ],
        admin: [
          '(Spielleiter) Geheime Texte werden im Gegenstands-Dialog unter „Boni & Notiz“ angelegt und dort einzeln in beliebiger Reihenfolge aufgedeckt. Je Text ist wählbar, ob er vorher als „???“ angedeutet wird oder ganz unsichtbar bleibt. Das Aufdecken lässt sich nicht rückgängig machen.',
        ],
      },
      {
        title: 'Änderungen erscheinen sofort',
        changed: [
          'Änderungen anderer erscheinen jetzt überall ohne Neuladen und ohne Wechsel des Fensters: auf dem Charakterbogen, der Gruppenseite, der Karte, im Kalender und im Wiki. Deckt die Spielleitung etwa einen verborgenen Wert auf, sehen ihn alle im selben Moment.',
          'Eigene Eingaben bleiben dabei erhalten. Bearbeiten mehrere Personen gleichzeitig dieselbe Seite, werden die Änderungen zusammengeführt, statt dass das spätere Speichern das frühere überschreibt. Nur wenn beide genau dasselbe Feld ändern, zählt die spätere Eingabe.',
          'Fällt die Verbindung kurz aus, wird Ungespeichertes automatisch nachgereicht, solange die Seite offen bleibt.',
        ],
        fixed: [
          'Werden unter „Kategorien verwalten“ oder „Häuser verwalten“ zwei Namen in einem Schritt getauscht, landen die Gegenstände jetzt unter dem richtigen Namen. Bisher wurden beide Gruppen dabei vermischt.',
        ],
        admin: [
          '(Spielleiter) Die Gruppenübersicht und die Seitenleiste am Virtuellen Tisch folgen Änderungen an den Bögen jetzt sofort statt in festen Abständen.',
        ],
      },
      {
        title: 'Bearbeiten-Modus nur noch, wo er nötig ist',
        changed: [
          'Den Knopf „Bearbeiten“ gibt es nur noch auf Heldenbrief, Talente, Sprachen und eigenen Reitern, also dort, wo Werte direkt auf der Seite eingetippt werden. Alle anderen Reiter lassen sich jederzeit ändern, ohne ihn einzuschalten.',
          'Der Bearbeiten-Modus bleibt je Charakter auch nach dem Neuladen eingeschaltet, bis er beendet oder der Browser-Tab geschlossen wird.',
          'Waffen, Waffenloser Kampf und Kampfstile werden über einen Dialog angelegt und bearbeitet. Die aufgeklappte Karte zeigt nur noch die Werte; der Munitionsbestand lässt sich dort weiterhin direkt ändern.',
          'Name, Kapazität und Gewichtsreduktion eines Behälters stehen jetzt in dessen Dialog („Bearbeiten“ im Kopf des Behälters), auch im Gruppeninventar. Natürliche Rüstung und Traglast-Bonus haben eigene kleine Dialoge.',
        ],
        fixed: [
          'Das Mausrad verstellt keine Zahlenfelder mehr. Bisher konnte Scrollen direkt nach einem Klick in ein Feld unbemerkt den Wert ändern.',
        ],
      },
      {
        title: 'Eingaben in Dialogen',
        changed: [
          'Ein Klick neben einen Dialog, die Escape-Taste oder das ✕ verwirft Eingaben nicht mehr ohne Rückfrage. Ohne Änderungen schließt der Dialog wie bisher sofort.',
          'Der Wechsel der Währung eines Geldbeutels fragt jetzt nach, wenn sich Münzen darin befinden, und nennt, was dabei verloren geht. Das gilt auch für die Gruppenkasse.',
          'Beim Anlegen eines Gegenstands steht „Gegenstand anlegen“ bereit, sobald ein Name eingetragen ist. Die übrigen Schritte sind freiwillig.',
        ],
        fixed: [
          '„Duplizieren“, „Verschieben“ und „Ladung verwenden“ im Gegenstands-Dialog übernehmen jetzt vorher eingetippte Änderungen. Bisher gingen sie dabei verloren.',
        ],
      },
      {
        title: 'Zauber und Fähigkeiten',
        changed: [
          'Zauber und Fähigkeiten werden jetzt direkt in den Reitern „Zauber“ und „Fähigkeiten“ angelegt und bearbeitet: „+ Zauber“ bzw. „+ Fähigkeit“ öffnet den Dialog zum Anlegen, ein Klick auf eine Zeile den zum Bearbeiten. Über den Griff ⠿ lässt sich die Reihenfolge ändern. Die eigene Seite „Zauber & Fähigkeiten verwalten“ entfällt.',
          'Element und Kategorie sind freie Felder. Bereits verwendete Werte werden beim Tippen vorgeschlagen; die getrennt gepflegten Listen dafür entfallen.',
          'Der alte Reiter „Zauber/Fähigkeiten“ wird, wo noch nicht geschehen, automatisch in die neue Liste übernommen. Ein leerer alter Reiter verschwindet. Einer mit Inhalt bleibt als „Zauber/Fähigkeiten (alt)“ erhalten und lässt sich nach dem Vergleichen löschen.',
        ],
        fixed: [
          'Bearbeiten zwei Personen gleichzeitig die Zauber oder Fähigkeiten desselben Charakters (etwa Spielleitung und Spieler), überschreibt das spätere Speichern nicht mehr die Änderungen der anderen Person.',
          'Der Speichern-Button wurde außerdem weicher gepolstert, damit hektisches Klicken weniger wehtut.',
        ],
      },
      {
        title: 'Vorteile & Nachteile',
        added: [
          'Vorteile, Nachteile, Titel und Professionsboni können Boni tragen, genau wie Gegenstände: etwa +1 KO, +2 auf ein Talent oder −10 kg Traglast. Diese Boni wirken dauerhaft, solange der Eintrag besteht, und fließen in Bogen und Würfe ein. Der Hinweis an einem bonusierten Wert nennt den Eintrag als Quelle.',
        ],
        changed: [
          'Der Reiter „Vorteile & Nachteile“ ist jetzt ein fester Reiter mit vier Tabellen (Professionsboni, Vorteile, Nachteile, Titel / Orden) und funktioniert wie die Reiter „Zauber“ und „Fähigkeiten“: „+ Vorteil“ usw. öffnet den Dialog zum Anlegen, ein Klick auf eine Zeile den zum Bearbeiten. Im Dialog lässt sich die Art eines Eintrags auch nachträglich ändern.',
          'Die bisherigen Einträge wurden übernommen. Spalten, die es im neuen Reiter nicht mehr gibt (etwa GP), stehen in der Notiz des Eintrags. Weitere Tabellen des alten Reiters, etwa „20+ Perks“, bleiben im Reiter „Vorteile (alt)“ erhalten.',
          'Ob Gruppenmitglieder die Vorteile & Nachteile sehen, wird jetzt wie bei Talenten oder Sprachen in den Einstellungen unter „Sichtbarkeit“ festgelegt.',
          'Formeln wurden so überarbeitet, dass sie sich subjektiv fairer anfühlen, objektiv aber identisch bleiben.',
        ],
      },
      {
        title: 'Lernfortschritt und TaW',
        changed: [
          'Neben dem Lernfortschritt von Zaubern und Fähigkeiten und neben dem TaW von Talenten erhöhen oder senken kleine Pfeile (▲/▼) den Wert um 1, ohne die Zahl neu zu tippen. In sehr schmalen Spalten werden die Pfeile ausgeblendet; die Pfeiltasten der Tastatur funktionieren dort weiterhin.',
        ],
      },
      {
        title: 'Begleiter',
        added: [
          'Charaktere können Begleiter haben: Tiere, Vertraute oder Gefolgsleute wie ein Knappe. Jeder Begleiter hat einen vollständigen eigenen Bogen mit Eigenschaften, Energien, Talenten, Fähigkeiten, Gegenständen und Wunden, aber kein Geld und keine Schicksalspunkte.',
          'Ein Begleiter ist entweder „Tier“ oder „Humanoid“; umgestellt wird das im Heldenbrief unter „Bearbeiten“. Tiere haben einen eigenen Steckbrief, etwa mit Tierart, Zucht und Fell oder Gefieder. Bereits ausgefüllte Angaben bleiben beim Umstellen erhalten.',
          'Der Block „Begleiterspezifisch“ im Heldenbrief nennt den Bindungsgrad, bei Tieren außerdem Reitbarkeit, Zugkraft und Fütterung, bei Humanoiden Aufgabe und Lohn oder Unterhalt. Leere Angaben werden dort nur beim Bearbeiten gezeigt.',
          'Angelegt werden Begleiter über „+ Begleiter“ in der Seitenleiste des eigenen Charakters. Eine Vorlage (Tier, Vertrauter, Gefolgsperson) füllt den neuen Bogen vor, etwa mit Kategorien wie „Ausbildung“ für die Fähigkeiten. Unarten eines Tiers stehen als Nachteile im Reiter „Vorteile & Nachteile“.',
          'Begleiter erscheinen unter ihrem Charakter (Seitenleiste und Charakterübersicht) und zählen nicht als eigene Gruppenmitglieder.',
          'Gegenstände lassen sich über „Verschieben nach…“ an Begleiter der Gruppe geben und von dort weitergeben, auch wenn der Charakter in keiner Gruppe ist.',
          'Am Virtuellen Tisch hat jeder Begleiter eine eigene Marke und einen eigenen Platz in der Initiative. Die Marken der eigenen Begleiter lassen sich wie die des eigenen Charakters verschieben.',
          'Für Begleiter würfelt in der Regel die Spielleitung direkt von deren Bogen; im Feed steht der Wurf dann unter ihrem Namen. Auf dem Bogen des Begleiters ist angegeben, wer würfelt. Würfelt die Spielleitung, gibt es für den Spieler dort keine Würfel-Knöpfe.',
        ],
        admin: [
          '(Spielleiter) Auf dem Bogen eines Begleiters wird unter „Würfe“ festgelegt, ob die Spielleitung oder der Spieler würfelt, etwa für einen Knappen, den der Spieler selbst führt. Würfelt der Spieler, erscheint der Wurf unter dem Namen des Begleiters.',
          '(Spielleiter) Gruppenübersicht und Gruppenleiste am Tisch zeigen Begleiter direkt unter ihrem Charakter. „Begleiter aufstellen“ stellt alle Begleiter eines Charakters auf einmal auf den Tisch. „Neuer Spieltag“ setzt auch das Training der Begleiter zurück.',
          '(Spielleiter) In der Gruppenübersicht lassen sich die Begleiter eines Charakters einklappen. Jede Karte zeigt außerdem, wie viele Trainings- und Lesesitzungen heute eingetragen sind.',
          '(Spielleiter) Ein Begleiter lässt sich auf seinem Bogen über „Besitzer ändern“ einem anderen Charakter übergeben. Wird ein Charakter gelöscht, gehen seine Begleiter an die Spielleitung und erscheinen in der Charakterübersicht unter „Begleiter ohne Besitzer“.',
        ],
      },
      {
        title: 'Körper',
        added: [
          'Neuer Reiter „Körper“: eine Körperansicht von vorne und hinten, auf der Wunden, Narben, Brandmale, Tätowierungen, Muttermale und magische Male an der Stelle eingetragen werden, an der sie sitzen. Zuerst wird die Art gewählt, dann setzt ein Klick auf die Figur einen Punkt, und Ziehen zeichnet einen Strich, etwa für eine lange Narbe. Mit „Verschieben“ lassen sich Markierungen versetzen, und jeder Eintrag hat Bezeichnung, Herkunft und Notiz.',
          'Zur Wahl stehen die Körperformen schlank, kräftig, klein & stämmig und Vierbeiner (mit Ansicht von links und rechts). Neu angelegte Tierbegleiter beginnen als Vierbeiner; bei bestehenden lässt sich die Körperform im Reiter umstellen. Beim Wechsel bleiben die Markierungen am selben Körperteil.',
          'Unter dem Körper stehen zwei Listen: Wunden sowie Narben & Male. Wer einen Bogen ansehen darf, sieht auch dessen Körper. Jede Form eines Gestaltwandlers hat ihren eigenen Körper.',
        ],
        changed: [
          'Die Wundzähler in der Seitenleiste und an der Marke am Tisch zählen jetzt die Wunden aus dem Reiter Körper. „+“ trägt eine Wunde ohne Ort ein, deren Stelle sich später festlegen lässt. „−“ fragt, welche Wunden verheilen, auch mehrere auf einmal, und ob sie Narben hinterlassen. Bereits eingetragene Wunden erscheinen als Wunden ohne Ort.',
        ],
      },
      {
        title: 'Inventar durchsuchen und sortieren',
        added: [
          'Die Lupe in der Kopfleiste oder Strg+K öffnet auf jeder Seite eine Suche nach Gegenständen, im Inventar des aktiven Charakters und im Gruppeninventar. Gesucht wird nach Name und Kategorie; jeder Treffer zeigt, wo der Gegenstand liegt.',
          'Unter „Häuser verwalten“ lassen sich Häuser und Räume des Gruppeninventars aus dieser Suche ausblenden, etwa ein Bankschließfach. Das gilt für die ganze Gruppe. Treffer dort zeigt die Suche als Zahl an und auf Knopfdruck vollständig.',
          'Jeder Behälter hat im Kopf eine eigene Sortierung für seinen Inhalt: nach Name, Gewicht oder Anzahl, jeweils innerhalb der Kategorien. Die eigene Reihenfolge bleibt dabei erhalten und lässt sich jederzeit wieder wählen.',
          'Ein Treffer öffnet direkt den Dialog des Gegenstands: bearbeiten, Ladung verwenden, duplizieren, verschieben oder löschen, ohne die Seite zu verlassen.',
        ],
      },
      {
        title: 'Munition zählt mit',
        added: [
          'Munition kann neben Schaden und Probe jetzt auch die Rüstungsdurchdringung (RD) erhöhen. Der „RD-Zusatz“ steht im Dialog der Munition und wird auf die RD der Fernkampfwaffe aufgeschlagen, die sie verwendet.',
          'Auf der Waffenkarte und beim Schadenswurf im Chat steht, was die Munition zu Schaden und RD beiträgt. Im Chat sehen das nur die würfelnde Person und die Spielleitung.',
          'Auf Wunsch verbraucht jede Fernkampf-Probe automatisch ein Stück der an der Waffe gewählten Munition, ob getroffen oder nicht. Eingeschaltet wird das in den Einstellungen unter „Automatisch abziehen“, je Konto; ohne Einschalten bleibt alles wie bisher.',
          'Unter dem Wurf im Chat steht, wie viel übrig ist, sichtbar nur für die würfelnde Person und die Spielleitung. „Zurücklegen“ gibt das Stück zurück, falls der Schuss doch nicht stattfand. Auch ohne Munition bleibt der Wurf möglich.',
        ],
        fixed: [
          'Ein Klick auf den Würfel an einer Waffe klappt deren Karte nicht mehr auf oder zu.',
        ],
      },
      {
        title: 'Geschärfte Waffen',
        added: [
          'Nahkampfwaffen mit Haltbarkeit lassen sich im Reiter „Waffen“ mit „Schärfen“ schärfen: 10 % mehr Schaden (aufgerundet) für so viele Schläge, wie die aktuelle Haltbarkeit geteilt durch 20 ergibt (ebenfalls aufgerundet). Jeder Schadenswurf verbraucht einen Schlag, die verbleibenden stehen an der Waffe.',
        ],
      },
      {
        title: 'Zauber und Fähigkeiten verbrauchen Energie',
        added: [
          'Auf Wunsch ziehen Zauber und Fähigkeiten beim Würfeln ihre Kosten selbst ab, auch von Spezialenergien. Bei Erfolg und Patzer sind es die vollen Kosten, bei einem Fehlschlag die Hälfte (aufgerundet). Boni auf die Kosten eines Elements zählen mit. Eingeschaltet wird das in den Einstellungen unter „Automatisch abziehen“, getrennt von der Munition.',
          'Abgezogen wird erst, wenn das Ergebnis feststeht, also nach einer Bestätigung. Unter dem Wurf im Chat steht, was abgezogen wurde und wie viel übrig ist, sichtbar nur für die würfelnde Person und die Spielleitung. „Zurücklegen“ macht es rückgängig. Reicht die Energie nicht, bleibt der Wurf möglich, und der Vorrat sinkt höchstens auf 0.',
          'Abgezogen werden zuerst die eingetragenen Kosten, bei „4 bis X“ das Minimum. Wurde mehr eingesetzt, etwa für eine stärkere Wirkung, lässt sich der volle Einsatz danach unter dem Wurf eintragen; nach einem Fehlschlag wird auch davon nur die Hälfte abgezogen.',
        ],
        changed: [
          'Kosten bestehen im Dialog aus Betrag und Energie, mit „+ Kosten“ auch aus mehreren (z. B. 5 ASP + 2 LP). Bestehende Angaben wie „5 AP“ oder eine reine Zahl bei Zaubern werden als Astralenergie verstanden. Andere Angaben wie „1 AP pro Satz“ bleiben als Text stehen und werden nicht abgezogen, ebenso eine reine Zahl bei Fähigkeiten, bis eine Energie gewählt ist.',
        ],
      },
      {
        title: 'Tage im Chat',
        added: [
          'Eine schmale Linie mit Datum trennt im Chat die Tage voneinander (z. B. „03. März 2026“). So ist erkennbar, welche Würfe zu welchem Spielabend gehören. Um Mitternacht beginnt ein neuer Tag.',
        ],
      },
      {
        title: 'Navigation und Stabilität',
        changed: [
          '„Zurück“ im Browser führt wieder an die Stelle der Seite, an der sie verlassen wurde, statt an den Anfang. Dasselbe gilt beim Neuladen.',
          'Stürzt eine Seite ab, bleiben Menü und Chat erhalten, und eine verständliche Meldung erscheint. Der Fehler wird automatisch an die Verwaltung gemeldet.',
        ],
        admin: [
          '(Verwaltung) Der Reiter „Wartung“ zeigt Abstürze, die in einem Browser aufgetreten sind, mit Stelle im Code und Häufigkeit.',
          '(Verwaltung) Vor dem Ausrollen einer neuen Version wird die Datenbank gesichert. Startet die neue Version nicht, wird automatisch auf die vorige zurückgeschaltet; der Reiter „Wartung“ zeigt den Fehlschlag.',
        ],
      },
    ],
  },
  {
    date: '2026-11-12',
    title: 'Neue Gestalt in neuer Szene',
    version: '0.13.0',
    features: [
      {
        title: 'Formen (mehrere Bögen pro Charakter)',
        added: [
          'Ein Charakter kann jetzt mehrere Formen haben (z. B. eine Tiergestalt), jede mit einem eigenen, vollständigen Bogen. Mit „Aktivieren“ bringt man eine Form ins Spiel: Tisch, Gruppe, Chat und Würfe verwenden dann diese Form. Ein Etikett am Namen zeigt, welche Form offen ist.',
          'Beim Anlegen einer Form wird für jeden Teil des Bogens festgelegt, ob er einmal kopiert, synchron gehalten oder leer gelassen wird. Der Heldenbrief kann nur kopiert werden oder bleibt leer. Synchron gehaltene Teile sind in beiden Bögen dieselben: Änderungen gelten hier wie dort. Ein Hinweis über dem Reiter zeigt, was mit der Grundform geteilt ist.',
          'Geteilte Teile lassen sich später entkoppeln (die Form bekommt eine eigene Kopie) und wieder verknüpfen. Beim Verknüpfen werden die eigenen Daten zurückgelegt, nicht gelöscht. Wird erneut entkoppelt, lassen sich die eigenen Daten weiterverwenden oder neu aus der Grundform kopieren. Das alles steht im Auswahlfeld unter „Formen verwalten“.',
          'Gegenstände, Geld, Ausrüstungs-Sets und Schicksalspunkte gehören zum Charakter und sind in allen Formen dieselben. Heldenbrief, Talente, Wunden, Porträt, Markenbild, Reiter und deren Reihenfolge und Sichtbarkeit gehören zur jeweiligen Form.',
        ],
        changed: [
          'Würfe und Chat-Einträge tragen den Namen der aktiven Form. Auf einer Form, die nur angesehen wird, fehlen die Würfel-Knöpfe.',
          'Einstellungen und die Zauber-&-Fähigkeiten-Verwaltung bearbeiten die Form, von der aus sie geöffnet wurden.',
        ],
        admin: [
          '(Spielleiter) Anlegen, umbenennen, löschen und aktivieren von Formen dürfen nur die Spieler selbst. Einsehbar sind aber jederzeit alle Formen.',
        ],
      },
      {
        title: 'Virtueller Tisch',
        added: [
          'Ein Tisch kann jetzt mehrere Szenen haben (z. B. Taverne, Verlies, Wildnis). Jede Szene hat ihr eigenes Raster, ihre eigenen Marken, Bilder, Beschriftungen, Nebel, Initiative und Rundenzähler. Wechselt die Spielleitung die Szene, springt der ganze Tisch mit. Jede Szene merkt sich ihren eigenen Kartenausschnitt.',
        ],
        admin: [
          '(Spielleiter) Über „Szenen“ in der Werkzeugleiste des Tisches lassen sich Szenen anlegen, umbenennen, löschen und wechseln. Eine neue Szene ist leer, und der Tisch wechselt sofort dorthin. Die letzte Szene lässt sich nicht löschen.',
        ],
      },
      {
        title: 'Natürlicher Rüstungsschutz',
        added: [
          'Auf dem Reiter Ausrüstung hat jede Körperzone ein Feld „Natürliche Rüstung“ für Schuppen, Fell, Panzer und Ähnliches. Der Wert kann an jeder Stelle anders sein und gehört zur jeweiligen Form.',
          'An den Händen zählt der höchste Rüstungsschutz für den Schaden beim Raufen.',
        ],
        changed: [
          'Der Rüstungsschutz steht jetzt als höchster Wert im Kopf jeder Körperzone statt als „RS“ an jedem einzelnen Gegenstand. Den Wert eines Gegenstands zeigt weiterhin sein Tooltip und sein Bearbeiten-Dialog.',
        ],
      },
      {
        title: 'Überarbeitung der Darstellung',
        changed: [
          'Die Darstellung der Oberfläche wurde überarbeitet, damit sie auf kleinen und halben Fenstern und bei unterschiedlichen Bildschirmgrößen besser funktioniert. Dazu gehören eine einklappbare Kopfleiste, seitwärts scrollende Reiterleisten und Tabellen sowie angepasste Layouts im Charakterbogen und am Virtuellen Tisch.',
          'Es wurden Änderungen daran vorgenommen, wie die Darstellung technisch umgesetzt ist. Meldungen zu auffälligem Verhalten der Darstellung (abgeschnittene Texte, verrutschte Elemente, ungewohnte Abstände) sind willkommen, idealerweise mit Angabe der Seite und der ungefähren Fenstergröße (z. B. „Halber Bildschirm, 4K-Monitor“).',
        ],
      },
    ],
  },
  {
    date: '2026-11-03',
    version: '0.12.0',
    title: 'Arrhythmische Arithmetik',
    features: [
      {
        title: 'Würfeln direkt im Chat',
        added: [
          '„/r Athletik+FF+2*Akrobatik“ würfelt eine Probe aus mehreren Namen: ein Würfel je beteiligtem Attribut, gewürfelt gegen die zusammengerechneten Zielwerte. Zahlen mit „+“ und „-“ verschieben den Zielwert.',
          'Mit Mischwürfen, z. B. „/r 1w20+Athletik“, zählt der komplette Ausdruck als gewöhnliche Würfelsumme, ohne Erfolg oder Fehlschlag.',
          'Beim Tippen schlägt der Chat weiterhin Namen vor, jetzt auch mitten in einer Formel: Tab oder Shift+Enter fügt den Namen ein, Anführungszeichen setzt der Chat wenn nötig selbst. Enter würfelt einen allein stehenden Namen wie bisher. Auch Würfel-Favoriten dürfen solche Formeln enthalten.',
        ],
        changed: [
          'Wiederholt wird jetzt immer mit „*“: „2*Athletik“ würfelt Athletik zweimal in einer Probe, „2*2w6“ würfelt 2w6 zweimal und zeigt beide Würfe. Das alte „Nx“-Präfix („3x2w6“, „2xAthletik“) gibt es nicht mehr.',
        ],
      },
      {
        title: 'Markenzeichen',
        added: [
          'Das Markenzeichen gibt jetzt eine Erleichterung von 2 je beteiligtem Würfel auf seine Probe und zeigt sie in der Probenzahl und beim Würfeln. Fähigkeiten lassen sich jetzt auch als Markenzeichen wählen.',
        ],
      },
      {
        title: 'Wiki',
        added: [
          'Wiki-Seiten haben jetzt einen Besitzer (wer sie angelegt hat, bei einer Charakterseite der Spieler des Charakters). Der Besitzer kann sie mit einem Haken für alle anderen zum Bearbeiten sperren. Lesen können sie weiter alle, die Spielleitung darf immer bearbeiten.',
        ],
        changed: [
          'Mehrmaliges Speichern einer Wiki-Seite innerhalb von 30 Minuten wird zu einer Version zusammengefasst, statt jedes Speichern als eigene Version zu zählen. Mit einer Notiz beim Speichern bleibt diese Version für sich.',
          'Der Wiki-Editor weist jetzt auf die Vorschau hin, mit der sich eine Seite ansehen lässt, ohne zu speichern.',
        ],
        admin: [
          '(Spielleiter) Auf jeder Wiki-Seite lässt sich jetzt einstellen, wer sie bearbeiten darf (alle, nur Besitzer und Spielleitung, nur Spielleitung). Außerdem kann die Seite einem anderen Konto zugewiesen werden.',
        ],
      },
      {
        title: 'Virtueller Tisch',
        added: [
          'Auch Marken ohne Charakter (Monster, NPCs) tragen jetzt leichte und schwere Wunden. Die Zähler sind für alle am Tisch sichtbar und werden mit denselben Rechten bearbeitet wie die Marke selbst. Beim Kopieren und Einfügen einer Marke bleiben die Wunden erhalten.',
        ],
        fixed: [
          'Auf einem sehr großen Tisch (z. B. 100 × 100 Felder) ließ sich nicht annähernd so nah heranzoomen wie auf dem Standardtisch. Zoomgrenzen, „Zurücksetzen“ und die Prozentanzeige richten sich jetzt nach der Tischgröße: dieselbe Zellgröße und dieselbe Prozentzahl wie auf einem Standard-Tisch.',
        ],
        admin: [
          '(Spielleiter) In der Gruppenübersicht stand bei jedem Charakter „Stufe 0“. Dort steht jetzt die tatsächliche Stufe.',
        ],
      },
    ],
  },
  {
    date: '2026-09-18',
    title: 'Filtern und Suchen',
    version: '0.11.0',
    added: [
      'Astralenergie lässt sich jetzt „filtern“: ein Schalter an der AsE-Zeile hebt ihr Maximum um einen selbst hinterlegten Prozentsatz an, solange er aktiv ist.',
      'Sprachen und Schriften zeigen jetzt an, welche jeweils zueinander gehören (z. B. welche Schrift(en) eine Sprache verwendet, und umgekehrt).',
      'Nah-/Fernkampfwaffen lassen sich im Waffen-Reiter jetzt über ein neues Feld „Gruppe“ frei zu einer Stapel-Karte zusammenfassen (z. B. mehrere Wurfmesser mit unterschiedlichen Werten).',
      'Leichte und schwere Wunden lassen sich jetzt auch direkt im Charakterbogen (Seitenleiste, neben Training/Lesen) eintragen, nicht mehr nur über die Marke auf dem virtuellen Tisch. Beide Stellen führen denselben Zähler.',
      'Inventar und Gruppeninventar haben jetzt eine Suche nach Namen/Notiz, genau wie schon Talente und Zauber & Fähigkeiten.',
    ],
    admin: [
      '(Verwaltung) Im Sprachen-Katalog lässt sich jetzt je Sprache eintragen, welche Schrift(en) zu ihr gehören.',
    ],
  },
  {
    date: '2026-09-09',
    title: 'Sets, Schritte und Spielereien',
    version: '0.10.5',
    added: [
      'Ausrüstungs-Sets: über „Sets“ im Ausrüstungs-Reiter lässt sich der aktuell getragene Zustand unter einem Namen speichern (z. B. „Freizeit“, „Kampf“) und später per Klick wieder anlegen: alles, was nicht zum Set gehört, wird dabei automatisch abgelegt.',
      'Das Messen-Werkzeug auf dem virtuellen Tisch hat jetzt einen Schrittzähler: eine Linie ziehen zeigt jedes überquerte Feld einzeln nummeriert, statt nur eine Gesamtstrecke anzugeben.',
      'Ausrüstungsboni können jetzt gezielt ein Zauber-Element treffen: entweder eine Erschwernis/Erleichterung auf die Probe von Zaubern und Fähigkeiten dieses Elements, oder eine Anmerkung neben den Zauberkosten (LE/Ausdauer/AsE). Auswählbar sind die Elemente, die der Charakter schon bei seinen eigenen Zaubern/Fähigkeiten führt.',
      'Munition: ein Inventar-Gegenstand mit der Kategorie „Munition“ bekommt zwei eigene Felder für einen Schaden- und einen Probe-Zusatz. An der Fernkampfwaffe lässt sich damit die gerade verwendete Munition auswählen. Ihr Bonus fließt automatisch in die Schaden-Formel und die Fernkampf-Probe ein, der aktuelle Bestand ist direkt an der Waffe einsehbar und änderbar.',
      'Faustschlag-Schaden (Raufen) wird jetzt automatisch durch den Rüstungsschutz von Handschuhen o.Ä. verstärkt, die gerade an einer Hand getragen werden.',
      'Gegenstände können jetzt eine Ladung führen (Zaubertrank-Dosen, Züge aus einem Wasserschlauch, die Zauber-Ladungen einer Waffe …), mit einstellbarem Verbrauch pro Nutzung. Sind mehrere gleiche Exemplare gestapelt, spaltet „Ladung verwenden“ automatisch eines mit dem neuen Stand ab, der Rest des Stapels bleibt unangetastet.',
      'Zauber und Fähigkeiten werden in der Werkstatt jetzt über einen eigenen Dialog angelegt und bearbeitet, statt direkt in der Zeile. Im Reiter selbst bleiben Lernfortschritt und Würfel-Favorit weiterhin direkt änderbar.',
      'Zauber und Fähigkeiten lassen sich jetzt zu einer aufgewerteten Fassung weiterentwickeln (Basis → Aufgewertet → Potenzial): im Bearbeiten-Dialog die neue Fassung einfach als „Aufgewertet von“ auf die vorherige verweisen lassen. Der Grad wird automatisch berechnet und steht dann neben dem Namen.',
    ],
    changed: [
      'Die Farb-Wechsler am virtuellen Tisch öffnen jetzt ein eigenes, einheitliches Farbwähler-Popup statt des je nach Browser unterschiedlichen nativen Dialogs. Behebt dabei auch, dass ein zweiter Klick den nativen Dialog erneut öffnete statt ihn zu schließen.',
      'Der Hard-Cap (die „Ausbaugrenze") auf Lebensenergie, Ausdauer und Astralenergie ist komplett entfallen. Sie lassen sich jetzt uneingeschränkt weiter steigern. Die entsprechende zweite Spaltengruppe in der Energien-Tabelle ist damit auch verschwunden.',
      'Die Notiz eines Gegenstands kann jetzt mehrzeilig eingegeben werden, statt nur in eine einzelne Zeile zu passen.',
      'Ein neuer Gegenstand oder Behälter im Gruppeninventar übernimmt jetzt automatisch Haus und Raum des gerade aktiven Filters, statt immer „ohne Haus" zu starten.',
      'Waffenloser Kampf (Raufen/Ringen) zeigt sich im Waffen-Reiter jetzt als Karten wie echte Waffen, mit berechneter und direkt würfelbarer Attacke-/Parade-/Block-Probe sowie Schaden-Wurf, statt als schlichte Tabelle.',
      'Der Anlegen-/Bearbeiten-Dialog für Gegenstände führt jetzt als kleiner Assistent durch Art, Grunddaten, Eigenschaften, Füllverhalten und Boni/Notiz, statt alle Felder auf einmal zu zeigen. Beim Bearbeiten eines bestehenden Gegenstands bleiben alle Schritte frei anklickbar.',
    ],
    fixed: [
      'Ausrüstungskarten mit langem oder mehrzeiligem Namen zeigten ihre Zusatz-Symbole (Rüstungsschutz, Boni, Zustand) verrutscht an und wurden von den stark abgerundeten Ecken der Karte beschnitten.',
      'Das Ausklappen einer langen Notiz im Inventar über „…“ öffnete versehentlich zusätzlich den Bearbeiten-Dialog des Gegenstands.',
      'Würfelt man aus dem Charakterbogen heraus, wird nun der aktuell geöffnete Chat das Ziel des Wurfs (solange der Charakter dazu passt). Vorher gingen Würfe immer in die Hauptgruppe des Charakters.',
      'Eine vorgeschlagene Kooperationsprobe oder ein Wettstreit scrollte den Würfel-Chat nicht ans Ende, anders als jede neue Nachricht oder Probenanfrage.',
      'Ein Klick auf einen Token bei aktivem Mess-, Bemal-, Hervorheb-, Nebel- oder Beschriften-Werkzeug verschob versehentlich die Marke, statt das Werkzeug dort anzusetzen.',
      'Eine Wiki-Seite speichern, bei der nur die Kategorien geändert wurden, hat die Änderung nicht übernommen.',
    ],
    admin: [
      '(Verwaltung) Ein importierter Charakter (Kataloge & Nutzer → „Charakter importieren“) hat Ausrüstung/Inventar, Zauber & Fähigkeiten und Geldbeutel stillschweigend verloren. Nur Basiswerte, Talente und selbst angelegte Reiter kamen an. Alle Bereiche werden jetzt vollständig übernommen.',
    ],
  },
  {
    date: '2026-09-06',
    title: 'Ach du meine Token!',
    version: '0.10.0',
    added: [
      'Der Spezialenergien-Katalog kann jetzt auch festhalten, wie sich eine Energie regeneriert und wie sie in normale Energien (LE/AUS/AsE) umgerechnet wird. Beides erscheint auf dem Heldenbrief direkt neben der jeweiligen Energie.',
      'Ein Gegenstand, der zuletzt aus dem Inventar eines Charakters ins Gruppeninventar verschoben wurde, zeigt jetzt einen kleinen Hinweis „von …“ mit dem Namen dieses Charakters (praktisch, um zu sehen, wer zuletzt etwas beigesteuert hat).',
      'Neben der Kooperationsprobe gibt es jetzt einen Wettstreit (/wettstreit oder /contest im Würfel-Chat).',
      'Ein neues Icon zeigt jetzt dezent an, wenn gerade niemand auf seinen Monitor schaut.',
      'Ein Charakter kann jetzt ein eigenes Bild für seine Marke auf dem virtuellen Tisch hochladen (Einstellungen → „VTT-Marken-Bild“), getrennt vom Porträt, z. B. für einen Top-down-Render einer eigenen Miniatur. Ohne eigenes Bild zeigt die Marke weiterhin Initialen in Charakterfarbe.',
      'Marker-/Monster-Marken auf dem virtuellen Tisch können jetzt ein Bild aus einer mitgelieferten Bildersammlung bekommen, statt nur Initialen oder einem einzelnen Emoji zu zeigen. Beim Bearbeiten einer Marke über „Bild“ mit Suche und Kategorien auswählbar.',
    ],
    changed: [
      'Wiki-Seiten lassen sich jetzt von allen in den Papierkorb verschieben, nicht mehr nur von der Spielleitung, außer sie sind geschützt, das bleibt weiterhin Sache der Spielleitung. Der Knopf dafür steht direkt bei „Verlauf“ und „Bearbeiten“.',
    ],
    fixed: [
      'Der „Verschieben“-Knopf im Bearbeiten-Dialog eines Gegenstands war leicht zu übersehen. Er hebt sich jetzt genauso hervor wie „Speichern“.',
    ],
    admin: [
      '(Spielleiter) Ein neuer „Verlauf“-Knopf beim Gruppeninventar zeigt jede Verschiebung eines Gegenstands in den oder aus dem Gruppeninventar: Zeitpunkt, Gegenstand, Anzahl, von wo nach wo und welcher Account es ausgelöst hat.',
    ],
  },
  {
    date: '2026-09-02',
    version: '0.9.0',
    title: 'Inventare, Items und Waffen',
    features: [
      {
        title: 'Items und Waffen',
        added: [
          'Ausrüstung kann jetzt geheime Eigenschaften haben: die Spielleitung kann RS, Haltbarkeit oder einzelne Boni eines Gegenstands verdeckt anlegen; sie zeigen „???" statt der echten Zahl (ein verdeckter Bonus bleibt komplett unsichtbar), bis die Spielleitung sie aufdeckt.',
          'Nah- und Fernkampfwaffen sind jetzt ganz normale Gegenstände: sie haben ein Gewicht, das in der Traglast mitzählt, und tauchen im Inventar bzw. in der Ausrüstung auf, statt nur als eigene Zeile im Waffen-Reiter zu existieren, unabhängig vom Rest der Ausrüstung.',
          'Die Abenteurergilde erinnert (erneut) daran, dass geliehene Ausrüstung nach dem Tod zurückzugeben ist.'
        ],
      },
      {
        title: 'Geteiltes Inventar',
        added: [
          'Gruppen haben jetzt ein gemeinsames Gruppeninventar (auf der Gruppenseite): jedes Mitglied darf dort Gegenstände hinzufügen, bearbeiten und zwischen dem Inventar, den Charakteren der Gruppe und der Spielleitung verschieben (praktisch, um Beute zu teilen oder Ausrüstung weiterzureichen).',
          'Der Bearbeiten-Dialog eines Gegenstands hat jetzt einen „Verschieben nach…“-Knopf: von dort geht ein Gegenstand direkt an einen anderen Charakter der Gruppe, in das Gruppeninventar oder an die Spielleitung.',
          'Die Kategorie eines Gegenstands lässt sich jetzt überall frei eintippen (mit Vorschlägen aus den bestehenden Kategorien), statt nur aus einer festen Liste wählbar zu sein, egal ob eigener Charakter, Gruppeninventar oder SL-Vorrat, eine neue Kategorie entsteht einfach dadurch, dass sie benutzt wird.',
          'Jedes Inventar hat jetzt einen eigenen „Kategorien verwalten“-Dialog zum Umbenennen oder Entfernen seiner Kategorien.',
          'Das Gruppeninventar lässt sich jetzt auch nach Häusern und Räumen statt nach Kategorie gruppiert anzeigen (Umschalter „Kategorie/Raum“): einem Gegenstand ein Haus/einen Raum zuweisen geht direkt im Bearbeiten-Dialog (mit Vorschlägen, wie bei der Kategorie), ein „Häuser verwalten“-Dialog erlaubt Umbenennen/Entfernen.',
        ],
        admin: [
          '(Spielleiter) Ein SL-Vorrat (auf der Spielleiter-Übersicht) zum Vorbereiten von Gegenständen, bevor sie an einen Charakter oder das Gruppeninventar gehen, für Spieler unsichtbar, bis sie verschoben werden.',
        ],
      },
      {
        title: 'Sonstiges',
        added: [
          'Die Größe einer Marke auf dem virtuellen Tisch lässt sich jetzt auch in halben Schritten setzen, bis hinunter zu 0,5 Feldern.',
          'Kreis- und Rechteck-Messformen auf dem virtuellen Tisch zeigen jetzt dauerhaft einen Punkt an ihrem Mittelpunkt.',
          'Verschiebt jemand eine Marke auf dem virtuellen Tisch, sehen jetzt alle am Tisch kurz die durchlaufenen Felder mit Schrittzahl markiert (10 Sekunden, per Klick auch früher ausblendbar).',
          'Talente und Zauber/Fähigkeiten lassen sich jetzt mit 📌 als Würfel-Favorit markieren (in Talente sowie in „Zauber & Fähigkeiten verwalten"). Sie tauchen dann in der 🎲-Favoriten-Liste im Würfel-Chat auf und würfeln von dort direkt die echte Probe.',
          'Gegenstände lassen sich jetzt innerhalb einer Körperzone (Ausrüstung) oder einer Kategorie (Inventar) per Ziehen auf einen anderen Gegenstand in eine eigene Reihenfolge bringen.',
        ],
        changed:[
          'Kritische Fehlschläge treten jetzt bevorzugt dann auf, wenn es besonders wichtig ist.',
          'Geldbeutel lassen sich jetzt wie Gegenstände per Ziehen in eine eigene Reihenfolge bringen.',
        ],
        fixed: [
          'Ein Vorrat (LE/AU/AsE/Psyche), der über sein Maximum hinaus aufgefüllt war, sprang nach einem Neuladen der Seite fälschlich auf sein Maximum zurück. Die Überladung wird jetzt korrekt gespeichert.',
          'Eine Gruppenprobe schloss sich bei Spielern nicht von selbst, nachdem alle gewürfelt hatten (die Spielleitung sah das Ende korrekt). Jetzt bekommen alle Beteiligten das Aufdecken/Verwerfen mit.',
          'Der Bearbeiten-Dialog eines Gegenstands ließ sich außerhalb des Bearbeiten-Modus zwar öffnen (wie schon Duplizieren/Löschen), aber nicht mehr ausfüllen. Jetzt bleiben seine Felder auch dort nutzbar.',
          'Der Tooltip eines Wertes mit Gegenstands-Bonus zeigte nur, welcher Gegenstand ihn anhebt, nicht um wie viel. Er nennt jetzt auch den Betrag (z. B. „Kettenhemd (+2)").',
          'Das vergrößerte Porträt einer Charakterkarte auf der Gruppenseite flackerte wild und rutschte hinter die Reiterleiste, sobald die Maus nicht exakt auf dem Bild ruhte. Behoben.',
          'Der Würfel-Chat schlug beim Tippen eines Wurfbefehls weiterhin eine bereits aus dem Inventar entfernte Waffe vor. Ein Klick darauf endete nur in einer Fehlermeldung. Die Vorschlagsliste wird jetzt aktuell gehalten.',
        ],
      },
    ],
  },
  {
    date: '2026-08-29',
    title: 'Würfel-Optimierung und Item-Dialoge',
    version: '0.8.1',
    added: [
      'Freie Würfe im Chat („/r") verstehen jetzt echte Rechnung mit Klammern und Vorrang („2*(1w6+3)"), nicht mehr nur Addition/Subtraktion.',
      'Ein vorangestelltes „Nx" wiederholt einen Wurf N-mal auf einmal, als eine gemeinsame Karte mit Gesamtsumme (oder Erfolgsquote bei einer Probe), sowohl bei freien Ausdrücken („3x2w6+8") als auch bei einer benannten Probe („2xAthletik").',
      'Hast du gerade einen Charakter ausgewählt, lösen sich Attribut-Kürzel wie „MU" in einem freien Wurf jetzt gegen dessen Werte auf.',
      'Der Charakterbogen zeigt jetzt neben Spieler/Gruppe einen Link zur Wiki-Seite des Charakters, gibt es noch keine, legt der Link sie direkt an und versieht sie automatisch mit der Kategorie „Spielercharakter".',
      'Getragene Ausrüstung kann jetzt echte Boni verleihen: auf Attribute, Basiswerte, Energien, eine Spezialenergie, Psyche, Traglast oder ein einzelnes Talent (bei Kampftalenten AT/PA/BL, sonst wahlweise TaW oder eine direkte Erschwernis/Erleichterung auf die Probe). Betroffene Werte zeigen eine Markierung mit Tooltip, welcher Gegenstand sie anhebt. Die Boni fließen überall ein, auch beim tatsächlichen Würfeln.',
      'Gegenstände in Ausrüstung und Inventar öffnen jetzt per Klick einen Bearbeiten-Dialog (Name, Gewicht, RS, Haltbarkeit, Behälter, Notiz, Boni) mit Duplizieren und Löschen direkt darin, auch ohne „Bearbeiten"-Modus, wie schon das Ziehen und die Anzahl.',
    ],
    fixed: [
      '(Spielleiter) Die Gruppenübersicht zeigte bei formelbasierten Spezialenergien (z. B. Wut, Chi) einen veralteten, gespeicherten Höchstwert statt des live berechneten, jetzt korrekt.',
      'Die Initiative-Basis und die Todesschwelle auf dem virtuellen Tisch ignorierten Boni auf die zugrundeliegenden Basiswerte. Sie rechnen jetzt wie der Charakterbogen selbst.',
    ],
    changed: [
      'Das „Gruppen"-Menü in der Kopfleiste führt beim Überfahren jetzt direkt zu Spieltisch oder Gruppenseite der jeweiligen Gruppe, statt nur zur Gruppenseite.',
      'Die Anzahl bleibt im Inventar weiterhin direkt in der Zeile änderbar; Name, Gewicht und Notiz wandern zusammen mit den übrigen Feldern in den neuen Bearbeiten-Dialog.',
    ],
  },
  {
    date: '2026-08-28',
    version: '0.8',
    title: 'Der virtuelle Tisch',
    features: [
      {
        title: 'Der virtuelle Tisch',
        added: [
          'Der virtuelle Tisch ist da: eine gemeinsame Karte für Kampf und Erkundung, auf der jeder Schritt, jeder Zauber und jeder Hinterhalt sichtbar wird, statt nur in Worten am Tisch zu passieren. Erreichbar über „Virtueller Tisch" in jeder Gruppe.',
          'Die Karte hat ein frei wählbares Gitter (Größe unter „Karten-Rechte" einstellbar), lässt sich zoomen und schwenken und wird mit Boden-, Wasser- und weiteren Texturen bemalt, dazu eine eigene Hervorhebungs-Ebene für farbige Markierungen.',
          'Jeder Charakter bekommt eine eigene Marke auf der Karte (Name und Porträt automatisch übernommen), die Spielleitung platziert Monster und sonstige Marker frei. Zustände wie vergiftet, betäubt oder liegend erscheinen als kleines Abzeichen, „tot" und „bewusstlos" als Überlagerung, ein Reichweitenring markiert Zauber-Flächen, Fackelschein oder Sichtweite. Eine Marke (Marker/Monster) zeigt außerdem ihre Besitzerin im Editor an; die Spielleitung oder die aktuelle Besitzerin kann sie jederzeit an jemand anderen weitergeben oder wieder freigeben.',
          'Nebel des Krieges: die Spielleitung verdeckt und deckt Felder frei auf, ihr seht immer nur, was gerade sichtbar ist.',
          'Messen und Beschriften: Lineal, Kreis, Rechteck und Kegel für Reichweiten und Flächenzauber, dazu frei platzierbare Textmarken. Jede von euch darf bis zu 3 Messformen gleichzeitig aktiv haben (die Spielleitung unbegrenzt), damit die Karte nicht mit Formen für jede denkbare Zauberreichweite zuwächst.',
          'Initiative und Runden: die ganze Kampfliste würfelt gemeinsam (Initiative-Basis + 1W6), die Zugreihenfolge sortiert sich von selbst, und die Todesschwelle zählt automatisch mit.',
          'Bilder: eigene Kartenausschnitte oder Objekte hochladen, entweder als bewegliches Objekt oder als gesperrter Hintergrund.',
          'Eigene Rundenzähler, z. B. für die Dauer eines Zaubers: beliebig viele, mit Label und Startwert, ±1 jederzeit von Hand, automatisch −1 bei jedem Rundenwechsel. Rein persönlich, nur ihr selbst seht eure eigenen Zähler.',
          'Charakter-Marken können leichte und schwere Wunden führen, ±1 von Hand direkt an der Marke, als kleines Abzeichen sichtbar. Rein privat: nur Besitzer der Marke und die Spielleitung sehen die Zählung.',
        ],
      },
      {
        title: 'Wiki, Proben & Bogen',
        added: [
          'Ein Benachrichtigungston für den Chat, einzustellen unter Einstellungen → Benachrichtigungston: fünf Klänge zur Auswahl (Tempelglocke, Silberglöckchen, Kristall, Holzgong, Fanfare), dazu ein Lautstärkeregler. Wer lieber etwas Eigenes hört, lädt eine eigene Tondatei hoch: sie wird auf fünf Sekunden gekürzt und gilt dann auf allen euren Geräten. Im Chat schaltet „/mute" den Ton schnell aus und wieder an.',
          'Die Schriftgröße im Würfel-Chat lässt sich jetzt unter Einstellungen → Anzeige einstellen (Klein/Normal/Groß/Sehr groß).',
          'Wiki-Tabellen lassen sich jetzt per Klick auf eine Spaltenüberschrift sortieren.',
          'Der Zauber-Reiter zeigt jetzt neben der Magierstufe die zugehörige Zauber-Reichweite, dazu ein eigenes Bonus-Feld: die Summe wird direkt mit angezeigt.',
          'Fordert die Spielleitung eine Probe an, kann sie dabei eine Erleichterung/Erschwernis vorgeben: sie ersetzt beim Annehmen euren eigenen Modifikator für diesen einen Wurf, ihr seht den Wert direkt auf der Anfrage-Karte.',
          'Unter „Stufe & Punkte" lässt sich jetzt eine absolvierte Trainings- oder Lesesitzung eintragen (bis zu vier, geteilter Zähler für beides): reine Buchführung, der eigentliche Lernfortschritt bleibt bei euch. Wird von der Spielleitung mit „Neuer Spieltag" zurückgesetzt, genau wie die Schicksalspunkte.',
          'Wartet die Spielleitung auf eine angeforderte Probe von jemandem, der gerade nicht am Tisch sitzt, kann sie den Wurf jetzt direkt auslösen, statt weiter zu warten oder die Anfrage zurückzuziehen; der Eintrag ist dann sichtbar als „erzwungen" markiert.',
          'Talente haben jetzt ein eigenes Notizfeld, genau wie Ausrüstung und Waffen.',
          'Der Schaden einer Waffe lässt sich jetzt direkt würfeln, genau wie AT/PA/BL/FK: das Ergebnis zeigt gleich die Rüstungsdurchdringung (RD) der Waffe mit an.',
        ],
        changed: [
          'Der Würfel-Chat öffnet sich nicht mehr von selbst. Stattdessen bekommt der 🎲-Reiter unten rechts einen Punkt, sobald es etwas Neues gibt; bittet euch jemand um eine Probe, eine Gruppen- oder eine Kooperationsprobe, pulsiert er zusätzlich und gibt einen kurzen Ton. Das galt bisher auch für eure eigenen Würfe: der Chat schob sich mitten beim Lesen über den Bogen, obwohl ihr genau wusstet, dass ihr gerade gewürfelt habt.',
          'Die Zahl neben „Wiki" zählt jetzt geänderte Seiten statt einzelner Bearbeitungen: wer fünfmal an derselben Seite speichert, löst eine Meldung aus und nicht mehr fünf.',
          'Die Zahl verschwindet schon, sobald du das Wiki öffnest: der Umweg über „Letzte Änderungen" entfällt. Welche Seiten sich geändert haben, bleibt trotzdem sichtbar: auf der Wiki-Startseite und in den Kategorien ist jede davon blau abgesetzt und trägt die Marke „neu", bis du sie öffnest. „Alle gelesen" neben dem Listenfilter räumt alle Marken auf einmal weg.',
          'Der Würfel-Chat springt beim Ausklappen direkt ins Eingabefeld: Tippen geht ohne vorheriges Anklicken los.',
          'Fordert die Spielleitung eine Probe von der ganzen Gruppe an, seht ihr jetzt dieselbe Übersicht wie sie (wer schon gewürfelt oder gepasst hat und wer noch fehlt), statt nur eurer eigenen Karte zum Annehmen/Ablehnen.',
          'Das Gewicht steht nicht mehr auf jeder Ausrüstungs-Karte, nur noch beim Bearbeiten: übersichtlicher auf einen Blick.',
          '„Beidseitig getragen" (Handschuhe, Beinschienen o. Ä.) wird jetzt durchs Ziehen auf den kleinen „↔ beide"-Streifen einer seitengetrennten Körperzone gesetzt, nicht mehr über eine Checkbox beim Bearbeiten.',
        ],
        fixed: [
          'Lange Dialogfenster wurden auf niedrigen Bildschirmen unten abgeschnitten: bei der Befehlsübersicht („/commands") fehlte je nach Fenstergröße die halbe Liste. Dialoge scrollen jetzt.',
          'Die Würfel-Favoriten ignorierten die im Chat-Dock eingestellte Erleichterung/Erschwernis: sie wirkt jetzt wie bei jedem anderen Wurf.',
          'Die Sichtbarkeitseinstellung (Öffentlich/Verborgen/SL+Spieler) galt bisher nur für Würfe, nicht für normale Chat-Nachrichten: sie gilt jetzt für beides, verborgene Nachrichten tragen dafür jetzt auch eine Markierung.',
          'Gegenstände in Schnellzugriff-Fächern (Gürtel, Bandelier) zählten nicht zur Traglast. Sie zählen jetzt mit ihrem vollen Gewicht und werden, wie der Behälter selbst, halbiert, solange er getragen wird.',
          'Lange Namen auf Ausrüstungs-Karten wurden mitten im Wort abgeschnitten statt umzubrechen.',
          'Der Zurücksetzen-Knopf bei Erleichterung/Erschwernis im Würfel-Chat verschwand je nach Wert und ließ das Menü springen: er bleibt jetzt an Ort und Stelle (nur ausgegraut bei ±0). Scrollen über dem Menü blätterte außerdem den Chat dahinter mit; das passiert jetzt nicht mehr.',
          'Eine Warnung zu einem falschen Würfel-Befehl blieb im Eingabefeld stehen, auch nachdem der Text schon wieder gelöscht war.',
          'Wer den Würfel-Chat auf mehreren Browser-Tabs gleichzeitig offen hatte, sah dort unterschiedliche Sichtbarkeits- und Würfel-Einstellungen: ein Tab überschrieb den anderen unbemerkt. Beide Tabs bleiben jetzt synchron.',
          'Porträts (Charaktere und Gruppen) lassen sich jetzt überall anklicken, wo sie zu sehen sind (nicht nur auf dem eigenen Bogen), und zeigen beim Vergrößern das unbeschnittene Originalbild, sofern eines hochgeladen wurde.',
        ],
        admin: [
          '(Spielleiter) Zauber & Fähigkeiten eines Charakters lassen sich jetzt direkt aus der Gruppenübersicht nachschlagen (🔍), ohne dessen Bogen zu öffnen: Name, Probe, Kosten und der eigentliche Effekt samt Notiz auf einen Blick.',
          '(Verwaltung) Die Charakterliste in Kataloge & Nutzer ist jetzt anklickbar: die Verwaltung sieht den vollen Bogen (read-only, ohne Spielleitungs-Notizen), ohne auf die Spielleitung angewiesen zu sein.',
        ],
      },
    ],
  },
  {
    date: '2026-08-23',
    version: '0.7.1',
    title: 'Würfel mit eigener Form',
    added: [
      'Unter Einstellungen → Anzeige lassen sich die Würfelformen abschalten, wenn du lieber die schlichten Kästchen möchtest. Standardmäßig sind sie an.',
      'Wird die Anwendung gerade aktualisiert, sagt sie das jetzt an und zeigt danach einen Wartebildschirm. Die Seite verbindet sich von selbst wieder, sobald der Server zurück ist. Bisher brach die Verbindung dabei kommentarlos ab und man musste selbst neu laden.',
    ],
    changed: [
      'Im Würfel-Chat trägt jeder geworfene Würfel jetzt die Form seiner Sorte statt eines einheitlichen Kästchens: W4 als Dreieck, W6 als Quadrat, W8 als Raute, dazu eigene Umrisse für W10, W12 und W20. Bei gemischten Würfen wie „1w6+1w20" sieht man so auf einen Blick, welches Ergebnis von welchem Würfel stammt; wer es genau wissen will, fährt einen Würfel mit der Maus an. Ungewöhnliche Würfel wie W100 behalten das schlichte Kästchen.',
      'Jede Würfelsorte hat zusätzlich ihren eigenen, gedeckten Farbton: W4 grünspan, W6 petrolblau, W8 krapprot, W10 amethyst, W12 malve. Der W20 bleibt bewusst farblos: bei ihm bedeutet Farbe weiterhin ausschließlich ein Ergebnis, nämlich die rote natürliche 20 oder die blaue natürliche 1.',
    ],
    admin: [
      '(Spielleiter) Eigene Würfel-Favoriten unter Einstellungen → Würfel-Favoriten (SL), gelten in jedem Chatraum gleich, unabhängig vom gerade gespielten Charakter.',
    ],
  },
  {
    date: '2026-08-22',
    version: '0.7',
    title: 'Spezialenergien & Würfel-Feinschliff',
    features: [
      {
        title: 'Spezialenergien-Katalog',
        added: [
          'Spezialenergien lassen sich jetzt aus einer vom Spielleiter vorgegebenen Liste auswählen (z. B. Wut, Chi, Karma) statt frei eingetippt zu werden. Hat der gewählte Eintrag eine Formel, wird das Maximum automatisch aus euren Attributen berechnet, mit einem persönlichen Bonus obendrauf (z. B. für ein Talent oder einen Gegenstand). Bereits vorhandene, frei benannte Energien bleiben unverändert erhalten.',
        ],
        admin: ['(Verwaltung) Neuer Spezialenergien-Katalog zum Bearbeiten (Name, Formel, Beschreibung).'],
      },
      {
        title: 'Würfel-Feinschliff & Porträts',
        added: [
          'Der Rassen-Katalog gibt jetzt auch Boni auf LE/AUS/ASP/MR/Artefaktkontrolle (nicht nur Geschwindigkeit, Psyche und Resilienz wie bisher). Die Rassen-Auswahl im Heldenbrief rechnet diese fünf Werte automatisch mit ein. Bitte kontrolliert eure Werte, ob sie noch stimmen! Vorher vergebene Rassenboni sind jetzt eventuell doppelt vorhanden.',
          'Der Chat zeigt bei einer nicht-aufgehobenen 1/20 zusätzlich, welches Attribut sie hat.',
          'Einen Schicksalspunkt auszugeben erfordert nun eine Bestätigung und meldet die Ausgabe als Chat-Zeile.',
          'Gruppen bekommen ein eigenes Porträt, genau wie Charaktere.',
          'Porträt hochladen: der Bildausschnitt lässt sich jetzt selbst wählen (ziehen + zoomen) statt automatisch auf die Mitte zugeschnitten zu werden. Ein Klick aufs Porträt zeigt es vergrößert. Bereits vorhandene Porträts haben keine "Vergrößerung" und müssen neu hochgeladen werden, damit das klappt.',
          'Im Ausrüstungs-Reiter lässt sich ein Gegenstand jetzt direkt anlegen („+ Gegenstand" unter „Nicht getragen") statt ihn erst im Inventar anzulegen und dann herüberzuziehen.',
          'Ausweichen und Initiative lassen sich jetzt genau wie die Attribute direkt anklicken und würfeln.',
          'Die Probe einer Fähigkeit kann jetzt AT/PA/BL statt nur Attribute enthalten (z. B. „KK+AT"). Beim Würfeln wird dann erst die Waffe abgefragt, mit der die Fähigkeit eingesetzt wird.',
          'Der Chat zeigt beim Verbinden kurz an, wer gerade sonst noch im Raum ist (nur für dich sichtbar), und meldet es, wenn danach noch jemand dazukommt.',
          'Gegenstände in Ausrüstung und Inventar lassen sich jetzt duplizieren (⧉), praktisch für mehrere gleiche Stücke, deren Zustand (z. B. Haltbarkeit) getrennt verfolgt werden soll.',
          'Kooperationsprobe: mit „/koop <Name>" (alternativ "/coop") im Chat einen offenen Pool für eine gemeinsame Probe vorschlagen (z. B. gemeinsam klettern). Jeder tritt selbst bei, die vorschlagende Person oder die Spielleitung startet den gemeinsamen Wurf. Gezählt wird die Summe aller Zielwerte gegen die Summe aller Würfe; ein bestätigter kritischer Fehlschlag lässt sich durch einen bestätigten kritischen Erfolg an anderer Stelle retten.',
        ],
        admin: [
          '(Spielleiter) Dieselbe Probe von der ganzen (gerade verbundenen) Gruppe auf einmal anfordern. Ergebnisse erscheinen erst gemeinsam im Chat, sobald alle gewürfelt oder gepasst haben. Wer zu lange braucht, lässt sich vorzeitig auflösen.',
          '(Spielleiter) Die Attribut-Kacheln in der Gruppenübersicht sehen jetzt genauso aus wie in der Charakterbogen-Seitenleiste (Hintergrund, Schriftgröße, Tooltip mit vollem Attributnamen).',
          '(Verwaltung) In den Katalogen (Talente, Sprachen, Merkmale, Rassen, Währungen) lässt sich ein neuer Eintrag jetzt gezielt vor oder nach einer bestehenden Zeile einfügen (+↑/+↓), statt immer ans Ende anzuhängen und danach von Hand umzusortieren.',
        ],
        changed: [
          'Eine 1 zählt jetzt nur noch als kritischer Erfolg, wenn ihre Bestätigung ≥10 zeigt, spiegelt die Regel für die 20 (Krit. Fehlschlag).',
          'Der Chat-Eingabeverlauf (Pfeil hoch/runter) merkt sich jetzt die letzten fünf gesendeten Zeilen statt nur der letzten, samt Pfeil-runter zurück zum leeren Chat-Input.',
        ],
        fixed: [
          'Auf „Charaktere" und der Gruppenseite ließ sich ein Charakter nur über den Namen selbst anklicken. Jetzt reicht ein Klick irgendwo auf die Karte.',
          'Beim Hovern der Würfel-Chat-Kopfzeile mit der Maus durchbrach die Hervorhebung die abgerundeten Ecken des Chat-Fensters.',
          'Die Attributspunkte-Grenze im Heldenbrief ließ sich bei sehr schnellem Tippen überschreiten.',
          'Erleichterung/Erschwerung wurde erst beim Verlassen des Feldes gespeichert, nicht schon beim Tippen.',
          'Die Vorschlagsliste für Proben (/r) ließ sich über die ersten 8 Treffer hinaus nicht scrollen.',
          'War der Chat-Verlauf ganz nach unten gescrollt, scrollte weiteres Scrollen die Seite dahinter statt einfach am Ende zu bleiben.',
          '„Einstellungen", „Zauber & Fähigkeiten verwalten" und der Wiki-Editor fragen jetzt nach, bevor eine Seite mit ungespeicherten Änderungen verlassen wird, auch bei einem Klick auf einen anderen Menüpunkt oder „Zurück" im Browser, nicht nur beim Schließen des Tabs.',
          'Ein gewürfeltes Attacke/Parade/Blocken/Fernkampf würfelte gegen eine zu niedrige Zahl, wenn der jeweilige Basiswert einen eigenen Modifikator hatte. Der floss auf dem Bogen zwar in die angezeigte Zahl ein, beim eigentlichen Wurf aber nicht.',
        ],
      },
    ],
  },
  {
    date: '2026-08-20',
    version: '0.6.0',
    title: 'Wiki & Würfeln',
    features: [
      {
        title: 'Wiki',
        added: [
          'Ein Wiki für Weltwissen, Spielregeln und alles Weitere, über „Wiki" in der Kopfleiste. Öffnet bewusst in einem neuen Tab, damit Nachschlagen mitten im Spiel nicht den Charakterbogen verlässt. Jeder darf Seiten anlegen und bearbeiten, mit einfacher Formatierung (Überschriften, Listen, Tabellen, Verweise, Bilder) und Vorschau direkt im Editor.',
          'Volltextsuche über das ganze Wiki, mit Umlaut- und ß-Behandlung.',
          'Kategorien fassen Seiten zu einem Thema zusammen und lassen sich ineinander verschachteln.',
          'Weiterleitungen für Zweitnamen und andere Schreibweisen einer Seite.',
          'Ein vollständiges Änderungsprotokoll: jede Bearbeitung bleibt nachvollziehbar, samt Vergleich und Wiederherstellung älterer Fassungen.',
          'Bearbeiten zwei Leute gleichzeitig dieselbe Seite, geht nichts verloren. Ein Konflikt wird angezeigt, statt still etwas zu überschreiben.',
        ],
        fixed: [
          'Auf der Gruppenseite rutschten die Tabellenköpfe beim Scrollen unter die Reiterleiste, sobald diese auf zwei Zeilen umbrach.',
        ],
        admin: [
          '(Spielleiter) Seiten (oder einzelne Abschnitte und Bilder darin) lassen sich auf „nur Spielleiter" stellen: für Spieler unsichtbar, überall.',
          '(Spielleiter) Außerdem: „geschützt" (bearbeitbar nur von dir) und ein Papierkorb für gelöschte Seiten.',
        ],
      },
      {
        title: 'Würfeln & Chat',
        added: [
          'Ein angedockter Würfel-Chat (🎲 unten rechts) mit gemeinsamem Verlauf aus Chat-Nachrichten und Würfelwürfen, jederzeit erreichbar und auch für vergangene Sessions einsehbar.',
          'Proben direkt vom Charakterbogen würfeln, per Würfel-Knopf neben jeder berechneten Probe, öffentlich oder verborgen.',
          'Kritische Erfolge und Fehlschläge bestätigst du selbst, über einen eigenen Bestätigungswurf.',
          'Freie Würfe per Chat-Befehl, mit Vorschlägen für passende Proben deines Charakters, dazu eigene, benannte Würfel-Favoriten fürs schnelle Würfeln per Klick.',
          'Erleichterung/Erschwerung und Schicksalspunkte lassen sich direkt im Chat-Panel einstellen bzw. verwalten.',
          'Der Zielwert einer Probe ist nur für dich selbst und die Spielleitung sichtbar. Andere Spieler sehen nur Würfel und Ergebnis.',
          'Meisterwurf (/master) und wilde Magie (/wild) lassen sich jederzeit per Befehl würfeln, nicht nur von der Spielleitung.',
          'Neue Sichtbarkeit „SL-Wurf": nur du und die Spielleitung sehen einen Wurf, ganz ohne vorherige Anfrage.',
          '„/commands" zeigt eine Übersicht aller Chat-Befehle.',
        ],
        admin: [
          '(Spielleiter) Proben heimlich mit einem einzelnen Spieler würfeln, per Anfrage statt offenem Wurf.',
          '(Spielleiter) Auf der Gruppen-Übersicht setzt „Neuer Spieltag" die Schicksalspunkte aller Charaktere der Gruppe auf ihr Maximum zurück.',
        ],
      },
      {
        title: 'Generelles',
        added: [
          'Ausrüstungsgegenstände können jetzt eine Haltbarkeit wie LP bekommen. Der Ausrüstungs-Chip zeigt den aktuellen Zustand als Prozentsatz, kritisch niedrige Werte fallen rot auf.',
        ],
      },
    ],
  },
  {
    date: '2026-08-16',
    version: '0.5.1',
    title: 'Ausrüstung: Traglast und neue Anlage-Dialoge',
    added: [
      'Neuer Dialog zum Anlegen von Gegenständen und Behältern im Inventar: Name, Kategorie, Gewicht usw. werden vorher abgefragt, statt einen leeren Eintrag einzufügen und ihn danach zu bearbeiten. Für Ausrüstung lassen sich dabei auch RS und „Quickslots" (Anzahl direkt hineinsteckbarer Gegenstände, wie bei einem Gürtel) mit angeben.',
      'Kaffeekasse'
    ],
    changed: [
      'Am Körper getragene Ausrüstung (Rüstung, Waffen in der Hand usw.) zählt jetzt zur Hälfte ihres Gewichts zur Traglast. Bisher zählte sie gar nicht mit. Dadurch kann sich die angezeigte Traglast bestehender Charaktere spürbar erhöhen. Abgelegte, nicht getragene Gegenstände zählen weiterhin nicht mit.',
      'Neue Ausrüstung wird jetzt im Inventar angelegt und von dort in die Ausrüstungs-Zonen gezogen. Die „+"-Knöpfe im Ausrüstungs-Reiter sind entfallen.',
    ],
    fixed: [
      'Fernkampfwaffen im Waffen-Reiter hatten kein Feld für die Rüstungsdurchdringung (RD).',
      'Schaden (und falls vorhanden RD) einer Waffe standen im Waffen-Reiter erst nach dem Aufklappen der Karte. Jetzt stehen sie schon im Kartenkopf neben der Probe.',
      'Valoric weiß nun, was Bananen sind.'
    ],
    admin: [
      '(Spielleiter) Die Einstellungen-Seite steht jetzt auch dem Spielleiter offen (u. a. für die Farbwelt, die zuvor nur in der Kopfleiste wählbar war). Dort erscheinen ausschließlich die eigenen Charaktere des Spielleiter-Kontos, nie die anderer Spieler.',
    ],
  },
  {
    date: '2026-08-16',
    version: '0.5',
    title: 'Event-Gruppen',
    added: [
      'Ein Rassen-Katalog mit den Rassen aus dem Rassenbrief: im Heldenbrief wählst du unter „Herkunft" deine Rasse jetzt aus einer Liste statt sie frei einzutippen. Kurzbeschreibung und die hinterlegten Boni werden direkt angezeigt. Geschwindigkeit, Psyche (Rassengrundwert) und Resilienz (Rassengrundwert) übernehmen dabei automatisch den Wert der Rasse und sind danach gesperrt. Persönliche Anpassungen laufen über die jeweils vorhandene Mod.-/Bonus-Spalte. Die übrigen Boni (Lebensenergie, Ausdauer, Astralenergie, Magieresistenz, Artefaktkontrolle) werden vorerst nur angezeigt und fließen noch nicht automatisch in die berechneten Werte ein. Das kommt in einem späteren Schritt.',
      'Die Regeltabelle fürs Erschaffen neuer Zauber im Spiel, aufklappbar unter „Zauber & Fähigkeiten verwalten".',
      'Zauber und Fähigkeiten können jetzt in mehreren Kategorien gleichzeitig stehen (unter „Zauber & Fähigkeiten verwalten" mit Komma trennen), praktisch, wenn ein Eintrag z. B. sowohl Heil- als auch Kampfmagie ist.',
    ],
    changed: [
      'Der Waffen-Reiter zeigt jede Waffe jetzt als aufklappbare Karte statt als Tabellenzeile: Name und die fertig berechnete Angriffs-/Paraden-/Blocken- bzw. Fernkampfprobe stehen sofort da, alle Details (Schaden, Material, Reichweite, Kampftalent, Besonderes, Notiz …) öffnen sich mit einem Klick. Der bisherige, tabellenbasierte Waffen-Reiter („Waffen (alt)") entfällt damit. Nichts ist verloren gegangen, alle bestehenden Einträge sind in die neue Ansicht übernommen.',
      'Die Attribut-Tabelle im Heldenbrief heißt jetzt „Basis"/„Bonus" statt „Akt."/„Mod.", passt zur Sprache, die die anderen Tabellen (Basiswerte, Energien) schon verwenden.',
      'Geld ist umgebaut: statt fester Dublonen/Silbertaler/Heller/Kreuzer + Bank legst du dir jetzt beliebig viele benannte Geldbeutel an (z. B. „Gürtelbeutel", „Bank"), jeder mit eigener Kapazität in Münzen und einer Währung aus dem Katalog. Deine bisherigen Münzen und dein Bankguthaben sind automatisch in einen „Gürtelbeutel" bzw. „Bank"-Beutel übernommen worden. Ein Gesamtvermögen über alle Beutel/Währungen hinweg wird nicht mehr angezeigt.',
    ],
    admin: [
      '(Spielleiter) Neben der festen Gruppe gibt es jetzt Event-Gruppen für einzelne Sessions abseits der regulären Zusammensetzung, unter „Kataloge & Nutzer" anlegen und Charaktere zuordnen, ohne deren feste Gruppe zu verändern. Ein Charakter kann in beliebig vielen Event-Gruppen zugleich stecken und sieht seine Event-Zugehörigkeit als Hinweis auf dem eigenen Bogen. Jede Event-Gruppe hat eine eigene Spielleiter-Übersicht wie die festen Gruppen.',
      '(Spielleiter) Die Spielleiter-Übersicht zeigt jetzt auch Merkmale (z. B. „Hat Gefahreninstinkt") als Chips je Charakter (verwaltet unter „Kataloge & Nutzer" → „Merkmale-Katalog" und dort auf jeder Karte zuweisbar) sowie ein freies Notizfeld pro Charakter, das nur der Spielleiter sieht (unabhängig von der persönlichen Notiz in der Seitenleiste).',
      '(Verwaltung) Der Rassen-Katalog lässt sich unter „Kataloge & Nutzer" pflegen, genau wie Talente, Sprachen und Merkmale.',
      '(Verwaltung) Ein Währungs-Katalog lässt sich ebenfalls unter „Kataloge & Nutzer" pflegen: Währungssysteme (z. B. Aventurisch, Myranor, Titania) mit ihren jeweiligen Münzsorten und Umrechnungsfaktoren anlegen, umbenennen und löschen.',
    ],
    fixed: [
      'Fernkampfwaffen im Waffen-Reiter berechneten ihre FK-Probe ohne den Bonus des zugeordneten Kampftalents. Sie fließt jetzt korrekt mit ein.',
    ],
  },
  {
    date: '2026-08-14',
    version: '0.4',
    title: 'Eigene Charaktere & Zeitenkompass',
    added: [
      'Du kannst dir jetzt selbst einen Charakter anlegen, unter „Charaktere" über „Neuen Charakter anlegen". Dabei kannst du eine Gruppe erbitten; die Aufnahme wird erst nach Freigabe durch Spielleitung oder Verwaltung wirksam. Bis dahin gehört der Charakter dir und ist voll bearbeitbar, nur eben noch keiner Gruppe zugeordnet.',
      '(Verwaltung) Offene Gruppen-Anfragen selbst angelegter Charaktere erscheinen unter „Kataloge & Nutzer" (mit Zähler-Abzeichen in der Kopfleiste) und lassen sich dort annehmen oder ablehnen. Beim Annehmen wird der Spieler zugleich Mitglied der Gruppe.',
      'Neu: eine Startseite. Ein Klick auf den Namen „Zeitenkompass" oben links bringt dich dorthin, mit deinen Charakteren zum direkten Weiterspringen und den neusten Änderungen auf einen Blick.',
      'Ausrüstung an Armen, Händen oder Beinen kannst du jetzt als „beidseitig" markieren (Häkchen beim Bearbeiten des Stücks): ein Paar Schienen, Handschuhe oder Beinlinge wird als ein Gegenstand geführt, aber auf beiden Seiten angezeigt (Zeichen ⇄). Das Gewicht zählt dabei nur einmal.',
      'Unter den Attributen im Heldenbrief steht jetzt „Ungenutzte Attributspunkte" (eine Erinnerung, wenn nach einem Stufenaufstieg noch Punkte übrig sind). Eine Erhöhung über das Verfügbare hinaus wird abgelehnt; zusätzliche Punkte aus anderen Quellen lassen sich in den Einstellungen unter „Externe Attributspunkte" pro Charakter eintragen.',
      'Behälter im Inventar und in der Ausrüstung lassen sich jetzt wahlweise auf Stück statt kg umstellen (praktisch für Köcher, Münzbeutel & Co.). Der Inhalt zählt dabei nicht zur Traglast.',
    ],
    changed: [
      'Die App hat einen Namen: „Zeitenkompass". Er steht jetzt oben links in der Kopfleiste (bisher „Heldenverwaltung") und führt auf die neue Startseite.',
      'Im Inventar lassen sich die Kategorie-Gruppen innerhalb eines Behälters jetzt einzeln ein- und ausklappen (Klick auf die Kategorie-Kopfzeile), praktisch bei vollen Behältern.',
      'Die Einstellungen-Seite hat oben eine Sprung-Navigation bekommen, damit du bei den Bereichen nicht endlos scrollen musst.',
    ],
    fixed: [
      'Breite Tabellen ragten nach dem Ein- und Ausklappen der Überblick-Seitenleiste in diese hinein; sie passen sich jetzt wieder sauber an die verbleibende Breite an.',
      'Die Talentsuche legte ihren Hintergrund über die Seitenleiste. Sie bleibt jetzt in ihrer Spalte.',
      '(Verwaltung) Im Talent-Katalog stand die Kopfzeile beim Scrollen mitten in der Tabelle statt oben angeheftet.',
      'Im Inventar bleibt die „Zu Ausrüstung"-Ablage jetzt oben angeheftet, während du durch die Behälter scrollst, so kannst du einen Gegenstand auch vom Ende einer langen Tasche direkt dorthin ziehen, ohne herauszuzoomen.',
      'Beim Anmelden musste der Benutzername bisher exakt in Groß-/Kleinschreibung stimmen. Das ist jetzt egal.',
    ],
  },
  {
    date: '2026-08-13',
    version: '0.3.2',
    title: 'Eigene Energien',
    changes: [
      'Unter den Energien im Heldenbrief kannst du jetzt eigene Spezialenergien anlegen (z. B. Drachenkraft, Seelen, Blut), je Eintrag Name, Maximum und aktueller Wert.',
      'Sie erscheinen auch in der Seitenleiste als Schnell-Pool (mit −/+ für Schaden und Heilung) und in der Spielleiter-Übersicht als Chip.',
    ],
  },
  {
    date: '2026-08-12',
    version: '0.3.1',
    title: 'Wege durch die App',
    changes: [
      'Die „Einstellungen" sind aus der Kopfleiste in ein Klappmenü hinter deinem Namen gewandert. Dort liegen jetzt „Profil" und „Einstellungen".',
      'Von den charakterbezogenen Seiten („Einstellungen", „Zauber & Fähigkeiten verwalten") führt ein Zurück-Link direkt auf den Bogen, und zwar auf den Reiter, von dem du gekommen bist.',
      'Auf dem Charakterbogen bringt dich ein „Einstellungen"-Link mit einem Klick zu den Einstellungen dieses Charakters (und wieder zurück).',
      'Aus dem Inventar springt „Kategorien bearbeiten →" direkt zur Kategorienliste in den Einstellungen.',
      'Hell/Dunkel schaltest du jetzt direkt in der Kopfleiste (Sonne/Mond) statt im Farbmenü.',
      'Einträge in Tabellen und Listen werden nun in zwei Schritten gelöscht: erst wird der Löschknopf rot, ein zweiter Klick entfernt, so verschwindet nichts mehr aus Versehen.',
      'Der aktuelle Tab ist nun beim Neuladen der Seite gespeichert; kein zurückspringen auf den Heldenbrief mehr.'
    ],
  },
  {
    date: '2026-08-11',
    version: '0.3',
    title: 'Zauber & Fähigkeiten neu gedacht',
    changes: [
      'Aus dem einen frei benennbaren Bereich „Zauber/Fähigkeiten“ sind zwei aufgeräumte Reiter geworden: „Zauber“ für alles Magische und „Fähigkeiten“ für Mundanes (Techniken, besondere Talente und Ähnliches).',
      'Beide Reiter sind zum Nachschlagen da: die Einträge stehen übersichtlich als Text und lassen sich nicht aus Versehen verstellen. Nur der Fortschritt ist direkt in der Zeile änderbar, den fasst man im Spiel am häufigsten an.',
      'Gepflegt wird alles an einem Ort: über „Liste bearbeiten →“ (oben an beiden Reitern) öffnet sich die Seite „Zauber & Fähigkeiten verwalten“. Dort legst du Einträge an, änderst Namen, Werte, Proben und Effekte und bringst sie per Ziehen in deine Wunsch-Reihenfolge. Verbindlich wird es mit „Speichern“.',
      'Jeder Eintrag hat einen aufklappbaren Detailbereich für Kosten, Probe, Effekt und eine freie Notiz, so bleibt die Liste schlank, ohne dass Angaben verloren gehen.',
      'Aktiv oder passiv: dauerhaft wirkende Zauber und Fähigkeiten kannst du als „passiv“ markieren und getrennt von den aktiven einblenden.',
      'Signatur-Zauber: markiere deinen wichtigsten Zauber mit einem Stern. Er steht im Reiter dann immer ganz oben und ist so sofort zur Hand.',
      'Ordnung in langen Listen: Suche, Filter (nach Element, Kategorie, aktiv/passiv), Sortierung und eine Gruppierung nach Element oder Kategorie. Ein erneuter Klick auf die aktive Gruppierung hebt sie wieder auf.',
      'Deine eigenen Element- und Kategorie-Listen legst du auf der Verwaltungsseite an; beim Tippen schlägt die App sie dir danach als Vorschläge vor.',
      'Neu: ein Magier-Bereich über der Zauberliste. Mit einer eingetragenen Magierstufe zeigt er die daraus abgeleiteten Magiepunkte und Stufe für Stufe die Voraussetzungen für den nächsten Rang (Talentwerte, Psyche, Magiepunkte), du siehst auf einen Blick, was noch fehlt.',
      'Die Magierstufe steigt nur, wenn die Voraussetzungen erfüllt sind. Für Ausnahmen, die die Stufe kurzzeitig anheben, gibt es „Überschreiben“; schaltest du es wieder aus, fällt die Stufe auf das regulär Erreichbare zurück.',
    ],
  },
  {
    date: '2026-08-10',
    version: '0.2.1',
    title: 'Eine eigene Einstellungsseite',
    changes: [
      'Neu: die Seite „Einstellungen“ oben in der Kopfleiste. Dort wählst du einen deiner Charaktere und richtest ihn ein, verbindlich wird es mit „Speichern“.',
      'Reiter verwalten: umbenennen, sortieren, neu anlegen oder löschen. Der „Heldenbrief“ bleibt dabei immer vorn.',
      'Auch die Sichtbarkeit für Gruppenmitglieder und deine Inventar-Kategorien pflegst du jetzt hier.',
      'Deine persönliche Farbwelt (hell/dunkel, Animation) ist von der Kopfleiste auf diese Seite gewandert.',
      'Auf dem Charakterbogen selbst dient die Reiterleiste damit nur noch zum Umschalten. Das Umbenennen und Sortieren der Reiter passiert in den Einstellungen.',
      'Neu: Du kannst jedem Charakter eine eigene Farbwelt geben (in den Einstellungen). Sie gilt für alle, die den Charakter öffnen: Farbe UND die Bewegung in der Kopfleiste passen sich an.',
      'Überall sonst (in den Listen und Einstellungen) bleibt deine persönliche Farbwelt. Ein Charakter ohne eigene Wahl übernimmt einfach deine Vorgabe.',
    ],
  },
  {
    date: '2026-08-10',
    version: '0.2',
    title: 'Ausrüstung & Inventar neu gedacht',
    changes: [
      '„Ausrüstung“ zeigt jetzt, was dein Charakter TRÄGT: Körperzonen zum Ablegen der Ausrüstung und eine Ablage „nicht getragen“ zum Umrüsten. Ziehen ordnet ein, das geht auch ohne „Bearbeiten“.',
      'Behälter: ein Schnellzugriff-Behälter (z. B. ein Gürtel) zeigt seinen Inhalt direkt an der Körperzone; ein Stauraum-Behälter (z. B. ein Rucksack) sammelt seinen Inhalt im Inventar.',
      'Behälter haben ein Fassungsvermögen und können das Gewicht ihres Inhalts verringern, bis hin zum „Beutel des Fassungsvermögens“, dessen Inhalt gar nicht zur Traglast zählt.',
      'Eine Traglast-Anzeige warnt bei Überladung. Rüstungsteile zeigen ihren Rüstungsschutz (fürs Spiel zählt der höchste getragene Wert).',
      'Das Inventar sammelt, was in deinen Behältern steckt, nach Kategorien geordnet (kleine Überschriften), ein- und ausklappbar, mit einer Zeile zum Anlegen neuer Gegenstände samt Kategorie.',
      'Gegenstände bewegst du per Ziehen zwischen Ausrüstung und Inventar; die Anzahl lässt sich auch ohne „Bearbeiten“ schnell ändern.',
    ],
  },
  {
    date: '2026-08-09',
    version: '0.1.4',
    title: 'Neue Navigation und eine stets sichtbare Seitenleiste',
    changes: [
      'Neu: eine stets sichtbare Seitenleiste am Charakterbogen. Sie zeigt Lebenspunkte, Ausdauer, Astralpunkte und Psyche zum direkten Ändern (auch ohne „Bearbeiten“) sowie Attribute und Vermögen auf einen Blick, ohne den Reiter zu wechseln. Sie lässt sich ein- und ausklappen und in der Breite ziehen.',
      'Der frühere Reiter „Übersicht“ entfällt dafür: die laufenden Werte stehen jetzt in der Seitenleiste, alles Übrige weiterhin ausführlich im Heldenbrief.',
      'Der Kopfbereich des Bogens (Name, Spieler, Gruppe und der „Bearbeiten“-Schalter) bleibt beim Scrollen oben stehen.',
      '„Charaktere“ und „Gruppen“ haben jetzt eigene Seiten in der Kopfleiste. Die Spielleiter-Verwaltung heißt nun „Kataloge & Nutzer“.',
      'Anzeigename und Passwort lassen sich auf einer eigenen Profilseite ändern (oben rechts über den eigenen Namen erreichbar).',
    ],
  },
  {
    date: '2026-08-09',
    version: '0.1.3',
    title: 'Helle und dunkle Ansicht für jede Farbwelt',
    changes: [
      'Jede Farbwelt (Khôm, Bornland, Thorwal, Drachensteine, Gareth) gibt es jetzt hell und dunkel. Im Farbmenü oben rechts schaltet ein Schieber mit Sonne/Mond zwischen beiden um.',
      'Die Schattenlande bleiben ihre eigene, immer dunkle Welt. Der Hell/Dunkel-Schieber ist dort ohne Wirkung.',
      'Ohne eigene Wahl richtet sich die App nach der Systemeinstellung: dunkel, wenn das Gerät dunkel eingestellt ist.',
      'Ein zweiter Schieber schaltet die Bewegung in der Kopfleiste an oder aus.',
    ],
  },
  {
    date: '2026-08-09',
    version: '0.1.2',
    title: 'Tabellen bleiben beim Scrollen lesbar',
    changes: [
      'Die Kopfzeile einer Tabelle bleibt beim Scrollen oben stehen. Auch weit unten in einer langen Liste ist damit noch zu sehen, welche Spalte welche ist.',
      'Die Talentsuche bleibt ebenfalls sichtbar. Für eine neue Suche muss man nicht mehr nach oben zurückscrollen.',
      'Ein- und Ausklappen geschieht jetzt an der Überschrift selbst: ein Klick auf die Raute davor (oder auf den Titel) klappt den Bereich zu. Der Knopf „Einklappen“ über der Tabelle entfällt dafür.',
    ],
  },
  {
    date: '2026-08-09',
    version: '0.1.1',
    title: 'Blätter öffnen sich jetzt geschützt',
    changes: [
      'Ein Charakterblatt öffnet sich zum Ansehen: die Werte stehen als Text da und lassen sich nicht aus Versehen verstellen. Zum Ändern oben rechts auf „Bearbeiten“, mit „Fertig“ ist das Blatt wieder geschützt. Jedes Öffnen beginnt erneut geschützt.',
      'Die Übersicht ist davon ausgenommen: aktuelle Energien, Psyche und Geld lassen sich dort weiterhin jederzeit ändern, ohne vorher etwas einschalten zu müssen.',
    ],
  },
  {
    date: '2026-08-08',
    version: '0.1.0',
    title: 'Alpha-Test: die Heldenverwaltung im Überblick',
    changes: [
      'Übersicht: Stufe, Abenteuerpunkte, Attribute, Basiswerte, Energien, Psyche und Geld auf einen Blick. Was sich ständig bewegt (aktuelle Energien, Psyche, Geld) lässt sich direkt hier ändern.',
      'Heldenbrief: der vollständige Bogen mit Attributen, Basiswerten, Energien und Persönlichem. Geld als Münzkarten, niedrige Lebensenergie und Ausdauer farblich hervorgehoben.',
      'Talente: nach Kategorien ein- und ausklappbar, mit TaW und automatisch berechneten Probenwerten.',
      'Waffen: Nah-, Fern- und waffenloser Kampf mit berechneten AT-/PA-/BL-Werten aus deinen Talenten.',
      'Sprachen mit Muttersprache und Steigerung.',
      'Ausrüstung & Inventar: getragene Ausrüstung, Behälter, Proviant und Kleidung. Behälter können feste Fächer haben (z. B. ein Gürtel mit mehreren Steckplätzen).',
      'Zauber/Fähigkeiten: frei benennbare Bereiche für Zauber, Liturgien, Techniken und Ähnliches, mit berechneter Probe.',
      'Weitere Bereiche: Vorteile & Nachteile, Bibliothek, Artefakte, Besitz, Boni und Vorlieben.',
      'Eigene Tabs & Tabellen: lege dir zusätzliche Tabs, Tabellen und Spalten an (Text, Zahl, Ja/Nein, berechnete Probe, Ausrüstung), sortiere nach jeder Spalte und hinterlege Notizen je Zeile.',
      'Porträt: ein Bild deiner Heldin oder deines Helden in der Person-Sektion hochladen.',
      'Gruppen: ein gemeinsamer Bereich mit Gruppen-Inventar, Questlog, bekannten NPCs und Sitzungslog. Alle Mitglieder dürfen ihn bearbeiten; Änderungen der anderen erscheinen automatisch, sobald du wieder ins Fenster wechselst.',
      'Sichtbarkeit: du bestimmst selbst, welche Teile deines Charakters die übrigen Gruppenmitglieder sehen dürfen.',
      'Farbthemen: über das Menü oben rechts das Aussehen umstellen, z. B. Khôm (Rot), Bornland (Grün), Thorwal (Blau), Drachensteine (Amethyst), Gareth (Bronze) und Schattenlande (Nachtmodus). Die Wahl bleibt pro Gerät gespeichert.',
      'Speichern & Sicherheit: alles wird automatisch gespeichert, es gibt tägliche Sicherungen, und jede Spielerin und jeder Spieler meldet sich mit eigenem Zugang an.',
      'Drucken & Export: alle Tabs als PDF ausgeben (je Tab eine Seite) oder den ganzen Charakter als Datei exportieren.',
    ],
  },
];

/** What players may see, newest first: an entry without a `version` is a draft. */
export const veroeffentlichteEintraege = (eintraege: readonly ChangelogEntry[] = CHANGELOG): ChangelogEntry[] =>
  eintraege.filter((e) => e.version);
