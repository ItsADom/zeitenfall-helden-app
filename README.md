# Heldenverwaltung

Web-App zur Charakterverwaltung für das hauseigene DSA-inspirierte Pen-&-Paper-System.
Alle berechneten Werte (Basiswerte, Energien, Proben, Gewichte …) werden live aus den
eingegebenen Werten berechnet.

## Struktur

```
shared/    Regelwerk-Engine (alle Formeln) + Typen + Sektions-Definitionen — von Client UND Server genutzt
server/    Express-API, SQLite-Datenbank (better-sqlite3), Auth, Rechte
client/    React-Oberfläche (Vite), deutsche UI
```

## Erste Schritte

Node 22 oder neuer (in der `package.json` als `engines` festgehalten, `engine-strict`
lässt npm bei älteren Versionen abbrechen statt nur zu warnen). `better-sqlite3` ist
ein nativer Baustein: passt die Node-Version nicht zu einem fertigen Binary, will npm
es selbst übersetzen und verlangt dafür Visual-Studio-Build-Tools. Eine LTS-Version
erspart das.

```bash
npm ci                    # installiert exakt das, was in der package-lock.json steht
npm run seed              # legt Spielleiter-Konto an (spielleiter / spielleiter) und lädt die Kataloge
npm run dev:server        # API auf http://localhost:3001
npm run dev:client        # Web-UI auf http://localhost:5173
```

Anmelden als `spielleiter` / `spielleiter` (Passwort danach im Dashboard ändern).

Zum Testen der Verwaltungs-/Gruppierungsansichten unter Last gibt es einen
**reinen Entwicklungs-Seed** mit Dummy-Spielern, -Gruppen und -Charakteren:

```bash
npm run seed:dummy        # 12 Spieler, 4 Gruppen, 25 Charaktere (Test-Passwort: test1234)
```

Er ist idempotent (ein zweiter Lauf legt nichts doppelt an) und **bricht bei
`NODE_ENV=production` ab**, damit die echte Datenbank niemals versehentlich
gefüllt wird.

Fürs Wiki gibt es dasselbe noch einmal — eine kleine Beispielwelt, in der jede
gebaute Funktion einmal vorkommt (Kategoriebaum, Bilder in allen Größen und
Lagen, Wikilinks samt Rotlink, Weiterleitungen, Nur-SL-Seite und -Abschnitt,
geschützte Seite, Papierkorb, mehrere Fassungen im Verlauf):

```bash
npm run seed:wiki         # 15 Seiten, 5 Bilder, zwei Autoren
```

Die Bilder werden dabei im Code gezeichnet, nicht als Dateien mitgeliefert.
Gleiche Sicherheitsnetze: idempotent und ein Abbruch bei `NODE_ENV=production`.
Einstieg im Wiki bei „Willkommen im Zeitenkompass-Wiki".

### `npm ci` statt `npm install`

`npm ci` installiert stur nach `package-lock.json` und **schreibt die Datei nie um**.
`npm install` löst die Abhängigkeiten dagegen neu auf und schreibt die Lock-Datei
nebenbei neu — je nach npm-Version fallen dann Änderungen an, die mit dem Projekt
nichts zu tun haben (das erzeugt auf zwei Rechnern unnötige Diffs).

Deshalb: **`npm ci` zum Installieren, `npm install` nur zum bewussten Hinzufügen oder
Aktualisieren einer Abhängigkeit** — und die dabei geänderte `package-lock.json` dann
mit committen.

### Versionsnummer erhöhen

Aus demselben Grund **nicht `npm version`** benutzen: das löst nebenbei einen Install
aus und schreibt die Lock-Datei um. Stattdessen die Nummer direkt setzen — das rührt
nur die `package.json`-Dateien an, nicht die Lock-Datei:

```bash
npm pkg set version=0.1.3 --workspaces --include-workspace-root
```

Die `version` in der `package-lock.json` muss dabei **nicht** mitgezogen werden:
`npm ci` prüft sie nicht (die Workspaces hängen über `"*"` voneinander ab, nicht über
eine feste Version), und der nächste echte `npm install` frischt sie ohnehin auf.

## Für die Gruppe betreiben (ohne Dev-Server)

```bash
npm start         # baut den Client und startet API + Web-UI auf http://localhost:3001
```

`npm start` baut den Client jedes Mal frisch und liefert ihn selbst aus — für die
Spielrunde reicht also ein Prozess auf einem Rechner im Netzwerk (Port mit `PORT=…`
änderbar, GM-Erstpasswort mit `GM_PASSWORD=…` beim ersten Seed).

**Beim Entwickeln** dagegen die beiden Dev-Server nutzen (`npm run dev:server` +
`npm run dev:client`, Port 5173) — die zeigen Änderungen sofort. Port 3001 zeigt nur
den zuletzt gebauten Stand; nach Code-Änderungen dort erst `npm start` (baut neu) laufen lassen.

## Über das öffentliche Internet testen

Der Server liefert API und Web-UI aus einem Prozess auf **einem Port** aus. Für
Tests mit externen Nutzern gehört zwingend HTTPS davor — sonst reisen Passwort
und Sitzungs-Cookie im Klartext.

- Domain: Strato
- DNS und Tunnel: Cloudflare
- Webserver: Nginx
- Anwendung: Express (Docker)
- SSL: Cloudflare bzw. Let's Encrypt (kostenlos)

**Checkliste vor der Freigabe:**

1. **GM-Passwort ändern** — als `spielleiter` anmelden und im Dashboard unter
   „Passwort ändern" ersetzen (oder `GM_PASSWORD=…` **vor dem ersten** Seed auf
   frischer DB setzen). Der Standard `spielleiter/spielleiter` ist öffentlich bekannt.
2. **Mit `SECURE_COOKIES=1` starten** — hinter einem HTTPS-Proxy, damit das
   Sitzungs-Cookie das `Secure`-Flag erhält.
3. **Sicherungen prüfen** — der Server legt automatisch täglich eine Kopie unter
   `server/data/backups/helden-JJJJ-MM-TT.db` an (siehe unten). Diese liegen auf
   derselben Platte wie das Original: für echten Schutz zusätzlich regelmäßig
   **weg vom Rechner** kopieren.

**Einfachster HTTPS-Weg (Cloudflare Tunnel, ohne Portfreigabe):**

```bash
SECURE_COOKIES=1 npm start                       # App auf :3001 (baut + serviert)
cloudflared tunnel --url http://localhost:3001   # liefert eine https://…-Adresse
```

Die ausgegebene `https://…trycloudflare.com`-Adresse an die Tester geben; TLS
endet bei Cloudflare, das `Secure`-Cookie greift. Für eine feste Adresse auf
eigener Domain den benannten Tunnel einrichten (`cloudflared tunnel login`).

**Umgebungsvariablen** (im Prozess/Service setzen — es gibt keinen `.env`-Loader):

| Variable | Standard | Zweck |
|---|---|---|
| `PORT` | `3001` | Port des Servers |
| `SECURE_COOKIES` | aus | `1`/`true` → `Secure`-Flag am Sitzungs-Cookie (hinter HTTPS) |
| `SESSION_TTL_DAYS` | `30` | Gültigkeitsdauer einer Sitzung in Tagen |
| `GM_PASSWORD` | `spielleiter` | Erst-Passwort des GM-Kontos (nur beim allerersten Seed) |
| `ADMIN_USER` | — | Zweites Konto mit Spielleiter-Rechten (z. B. der Entwickler) |
| `ADMIN_PASSWORD` | — | Passwort dazu — nur beim Anlegen, setzt später nichts zurück |
| `ADMIN_NAME` | = `ADMIN_USER` | Anzeigename des zweiten Kontos |
| `HELDEN_DB` | `server/data/helden.db` | Pfad zur SQLite-Datei |
| `HELDEN_ASSETS_DB` | `server/data/helden-assets.db` | Zweite Datei für alle Bilder — Wiki und Charakter-Porträts |
| `BACKUP_DIR` | `server/data/backups` | Ablage beider Sicherungsreihen |
| `BACKUP_KEEP` | `14` | Aufbewahrte Sicherungen von `helden.db` |
| `BACKUP_INTERVAL_HOURS` | `24` | Abstand der Sicherungsläufe für `helden.db` |
| `BACKUP_ASSETS_KEEP` | `8` | Aufbewahrte Sicherungen von `helden-assets.db` (≈ zwei Monate) |
| `BACKUP_ASSETS_INTERVAL_HOURS` | `168` | Abstand der Bilder-Sicherung — wöchentlich; steuert auch den Aufräumlauf für verwaiste Bilder |

## Zweites Spielleiter-Konto

`spielleiter` ist das Konto der Spielleitung — wer die App entwickelt oder betreibt,
braucht ein eigenes. Mit `ADMIN_USER` + `ADMIN_PASSWORD` legt der Server beim Start
ein zweites Konto mit Spielleiter-Rechten an:

```bash
ADMIN_USER=dominik ADMIN_PASSWORD='…' npm start
```

Das funktioniert auch auf einer bestehenden Datenbank. Existiert das Konto bereits,
bleibt es unangetastet — insbesondere wird das Passwort **nicht** bei jedem Start
zurückgesetzt. Die Variablen können danach wieder entfallen.

## Sicherungen

Der Server sichert die Datenbank beim Start und danach im eingestellten Takt nach
`server/data/backups/helden-JJJJ-MM-TT.db` — über die Online-Backup-API von SQLite,
also im laufenden Betrieb und WAL-sicher (ein bloßes Kopieren der `.db`-Datei wäre
das nicht). Pro Tag entsteht **eine** Sicherung; eine bereits vorhandene wird nicht
überschrieben, damit ein Neustart mit beschädigtem Stand die gute Kopie des Tages
nicht ersetzt. Ältere Sicherungen jenseits von `BACKUP_KEEP` werden aufgeräumt.

**Zwei Reihen, zwei Takte.** Bilder liegen in einer eigenen Datei
(`helden-assets.db`) und werden **wöchentlich** nach
`helden-assets-JJJJ-MM-TT.db` gesichert. Der Grund ist die Auslagerung: Bilder
sind groß und ändern sich selten — täglich mitzukopieren würde jede
Tagessicherung vervielfachen, ohne dass mehr Inhalt geschützt wäre. Die beiden
Aufräum-Regeln fassen sich gegenseitig nicht an, jede trifft nur ihr eigenes
Namensmuster.

Weil SQLite nicht über Dateigrenzen kaskadieren kann, räumt derselbe
wöchentliche Takt Bilder auf, deren Seite oder Charakter es nicht mehr gibt.
Der Lauf schreibt ins Protokoll, was er entfernt hat.

Wiederherstellen: Server stoppen, die gewünschte Sicherung nach
`server/data/helden.db` kopieren (vorhandene `helden.db-wal`/`-shm` daneben
entfernen), Server starten. Für Bilder dasselbe mit `helden-assets.db` — die
beiden Dateien lassen sich unabhängig voneinander zurückspielen.

## Rollen & Rechte

- **Spielleiter** (`is_gm`): sieht und bearbeitet alles; legt Benutzer, Gruppen und Charaktere an.
- **Besitzer**: bearbeitet die eigenen Charaktere vollständig, steuert im Tab „Sichtbarkeit",
  welche Bereiche Gruppenmitglieder sehen.
- **Gruppenmitglieder**: sehen die Personenbeschreibung (Alter, Größe …) immer,
  freigegebene Bereiche als schreibgeschützte Zusammenfassung.
- Alle anderen: kein Zugriff (404).

### Im Wiki

- **Jeder Angemeldete** liest alle Seiten und legt neue an, bearbeitet, benennt
  um und holt ältere Fassungen zurück. Nichts wartet auf eine Freigabe — die
  Aufsicht ist das Änderungsprotokoll, nicht eine Schleuse davor.
- **Eine Kategorieseite ist eine gewöhnliche Seite.** „Kategorie:Orte" hat
  Verlauf, Rechte und Suche wie jede andere — auch „nur Spielleiter" und
  „geschützt" wirken dort genauso. Der Titel entscheidet über den Namensraum;
  eine Weiterleitung entsteht aus `#WEITERLEITUNG [[Ziel]]` in der ersten Zeile.
- **Spielleiter** zusätzlich: Seiten auf „nur Spielleiter" oder „geschützt"
  stellen, löschen, den Papierkorb leeren und den Suchindex neu bauen. Nur der
  Spielleiter sieht Nur-SL-Seiten, `gm`-Abschnitte und Nur-SL-Bilder.
- **Verwaltung** (`is_admin` ohne `is_gm`) hat im Wiki **keine** Rechte über die
  eines Spielers hinaus — dieselbe Überlegung, die sie aus den Charakterbögen
  heraushält, gilt für Spielgeheimnisse.
- Wer etwas nicht sehen darf, bekommt 404 statt 403 — sonst verriete die
  Fehlermeldung, dass es die Seite gibt. Einzige Ausnahme: eine **geschützte**
  Seite antwortet beim Schreiben mit 403, denn sie ist ohnehin sichtbar.

## Kataloge

Talent- und Sprachlisten sind Daten (aus dem Blatt extrahiert, per Seed geladen) und können
vom Spielleiter unter **Verwaltung → Kataloge** bearbeitet werden. Einträge, die von
Charakteren verwendet werden, sind gegen Löschen geschützt.

## Tests

```bash
npm test    # Typprüfung (samt unbenutztem Code), Regelwerk-Engine und Server
```
