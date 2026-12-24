# Betrieb auf einem eigenen Linux-Server

Schritt-für-Schritt-Anleitung für den Dauerbetrieb hinter einem Cloudflare-Tunnel.
Geschrieben für Ubuntu 24.04 mit bereits laufendem Nginx, lässt sich aber auf jede
Distribution mit systemd übertragen.

Stand: 2026-12-16, mit dem laufenden Server abgeglichen. Wo der Server noch vom
hier beschriebenen Soll abweicht, steht das unter „Offene Punkte für später".

## Zielbild

```
Browser → Cloudflare (TLS) → Tunnel (cloudflared, ausgehend) → Nginx 127.0.0.1:80
            ├─ zeitenfall.de      → 127.0.0.1:3001 → Express (main)    → helden.db
            └─ dev.zeitenfall.de  → 127.0.0.1:3002 → Express (develop) → eigene helden.db
```

Ein einziger Node-Prozess je Instanz liefert API **und** Web-UI aus (siehe
`server/src/index.ts`). Von außen kommt niemand direkt an den Server: Es gibt keine
Portfreigabe am Router. `cloudflared` baut die Verbindung zu Cloudflare von innen
auf, und Cloudflare reicht die Anfragen hindurch. TLS endet am Cloudflare-Rand,
die Strecke Tunnel → Nginx läuft unverschlüsselt über Loopback. Nginx unterscheidet
die Namen allein am `Host`-Kopf und reicht an die passende Instanz weiter.

Es laufen **zwei Instanzen** nebeneinander, vollständig getrennt (eigener
Dienstnutzer, eigene Datenbank, eigene Konten): die Produktion auf `main` und eine
Entwicklungsinstanz auf `develop` (Phase 10).

Der Zustand steckt je Instanz in **zwei** SQLite-Dateien: `helden.db` für alles
Geschriebene (Charaktere, Wiki-Texte, Protokolle) und `helden-assets.db` für alle
Bilder (Wiki-Bilder und Porträts). Getrennt sind sie wegen der Sicherung, nicht
wegen der Struktur — siehe „Zwei Datenbanken, zwei Takte".

## Werte für diese Installation

Alle folgenden Befehle nutzen diese Werte. Beim Übertragen auf eine andere
Maschine nur diesen Block anpassen.

| Platzhalter | Produktion | Entwicklung |
|---|---|---|
| Öffentlicher Name | `zeitenfall.de` (dazu `www.zeitenfall.de` als Umleitung) | `dev.zeitenfall.de` |
| Branch | `main` | `develop` |
| Dienst-Nutzer | `helden` | `heldendev` |
| Basisverzeichnis | `/srv/helden` | `/srv/helden-dev` |
| Interner Port | `3001` | `3002` |
| systemd-Unit | `helden-app.service` | `helden-app-dev.service` |
| Umgebungsdatei | `/etc/helden-app.env` | `/etc/helden-app-dev.env` |
| Nginx-Vhost | `sites-available/zeitenfall.de` | `sites-available/dev.zeitenfall.de` |

SSH-Zugang: `jonas@<server>`, **nur aus dem Heimnetz oder per VPN**. Port 22 ist am
Router nicht freigegeben, und Passwortanmeldung gilt nur im LAN. `<server>` steht
unten für die Adresse der Maschine im Heimnetz.

## Verzeichnis-Layout

```
/opt/node22/                 Node 22 (Tarball) — nur diese Dienste kennen den Pfad
/srv/helden/repo/            Git-Klon, Quelle für Updates
/srv/helden/releases/<ts>/   ausgerollte Stände (die letzten drei bleiben)
/srv/helden/app              Symlink auf den aktiven Stand
/srv/helden/data/            helden.db + helden-assets.db (Bilder) + WAL
                                                   ← überlebt jedes Update
/srv/helden/backups/         Sicherungen beider Reihen ← überlebt jedes Update
/srv/helden/deploy/          Steuerverzeichnis für den Deploy aus der App (Phase 11)
/srv/helden-dev/…            dasselbe noch einmal für die Instanz auf develop

/usr/local/bin/helden-deploy           Update-Skript für beide Instanzen (Phase 9)
/usr/local/bin/helden-deploy-trigger   Deploy auf Anforderung der App (Phase 11)
/usr/local/bin/helden-backup-onedrive  nächtliche Auslagerung nach OneDrive

/etc/helden-app.env, /etc/helden-app-dev.env       Zugangsdaten, chmod 600
/etc/systemd/system/helden-app.service, helden-app-dev.service
/etc/systemd/system/helden-backup-onedrive.{service,timer}
/etc/systemd/system/helden-backup-onedrive.service.d/override.conf
                                                   ← hier hängt der nächtliche Deploy
/etc/nginx/sites-available/00-tunnel-default       Auffangserver für den Tunnel
/etc/nginx/sites-available/zeitenfall.de, dev.zeitenfall.de
/etc/nginx/snippets/helden-proxy-headers.conf
/etc/nginx/conf.d/helden-ratelimit.conf, helden-websocket-map.conf
/etc/cloudflared/config.yml                        Tunnel: welcher Name wohin
```

`helden-deploy` und die Dateien für den Deploy aus der App liegen im Repo unter
`scripts/` und werden von dort installiert (siehe `scripts/README.md`). Ein
gewöhnlicher Deploy verteilt sie **nicht**.

Daten liegen **außerhalb** des Code-Verzeichnisses, gesteuert über `HELDEN_DB` und
`BACKUP_DIR`. Dadurch darf ein Update den Code komplett ersetzen, ohne dass
Spielerdaten je in Gefahr geraten. Die Kataloge (`server/data/talents.json`,
`languages.json`) bleiben dagegen im Code-Verzeichnis — `server/src/seed.ts` liest
sie über einen festen relativen Pfad, nicht über eine Variable.

---

## Alltagsbefehle

Die Kurzfassung für den laufenden Betrieb. Alles darunter beschreibt die
Erstinstallation und wird nur einmal gebraucht.

### Update ausrollen

Meist nicht nötig: **Jede Nacht** nach der Sicherung rollt der Server beide
Instanzen selbst aus, erst `main`, dann `develop` (Abschnitt „Nächtlicher Deploy").
Ein Admin kann außerdem in der App unter **Verwaltung → Wartung** den neuesten Stand
der eigenen Instanz anstoßen (Phase 11). Von Hand:

```bash
sudo helden-deploy prod              # main    → zeitenfall.de
sudo helden-deploy dev               # develop → dev.zeitenfall.de
sudo helden-deploy dev feature-x     # abweichender Branch
sudo FORCE=1 helden-deploy dev       # neu bauen, auch wenn der Commit schon läuft
```

Ausgerollt wird, was auf GitHub liegt, nicht der Stand eines Arbeitsrechners: vorher
`git push`. Steht der Commit schon live, endet das Skript sofort mit „nichts zu tun".

Dauert 5–10 Minuten. Gebaut wird im neuen Verzeichnis, umgeschaltet erst nach
erfolgreichem Build — schlägt etwas fehl, läuft die alte Version unberührt weiter.
Eine abgerissene SSH-Verbindung schadet deshalb ebenfalls nicht: einfach neu
verbinden und wiederholen.

### In den Git-Klon schauen

```bash
sudo -u helden git -C /srv/helden/repo status
sudo -u helden git -C /srv/helden/repo log --oneline -5
sudo -u heldendev git -C /srv/helden-dev/repo log --oneline -5     # dev
```

Immer **als `helden`** und mit `-C` statt `cd`. Der Klon gehört dem Dienstnutzer;
ruft `jonas` dort git auf, kommt:

```
fatal: detected dubious ownership in repository at '/srv/helden/repo'
```

Das ist der Schutz aus CVE-2022-24765: in `.git/config` lassen sich Befehle
hinterlegen (`core.pager`, `core.fsmonitor`, Hooks), die git beim Arbeiten selbst
ausführt — ein fremdes Repository könnte so Code unter der eigenen Kennung starten.
Die angebotene Abhilfe `git config --global --add safe.directory …` **nicht**
setzen: `jonas` hat auf dem Klon ohnehin nur Lese-, kein Schreibrecht, und Dateien,
die dort als `jonas` entstehen, machen den Klon gemischt-eigentümlich — der nächste
Deploy-Lauf als `helden` bricht dann an schwerer deutbarer Stelle ab.

Aktualisiert wird der Klon nie von Hand, sondern nur durch `helden-deploy`. Ein
`git pull` wäre dort auch inhaltlich falsch: das Skript nutzt
`checkout -B <branch> origin/<branch>` und zwingt den lokalen Branch damit hart auf
den Remote-Stand. `pull` könnte stattdessen einen Merge-Commit oder Konflikt
erzeugen — in einem Verzeichnis, das nur ein Spiegel sein soll.

### Zustand und Protokoll

```bash
systemctl status helden-app helden-app-dev --no-pager   # Zustand, Speicher, Laufzeit
sudo journalctl -u helden-app -f                        # Live-Protokoll
sudo journalctl -u helden-app -n 50 --no-pager
sudo readlink -f /srv/helden/app /srv/helden-dev/app    # welche Stände laufen gerade?
```

Der Release-Name trägt den Commit (`20260817-220349-72007ed`): Am Ziel des Symlinks
ist ablesbar, welcher Stand läuft.

### Neu starten

```bash
sudo systemctl restart helden-app        # bzw. helden-app-dev
```

### Zurückrollen

Startet ein neuer Stand nicht, schaltet `helden-deploy` von selbst zurück. Von Hand
nötig ist das nur, wenn er zwar läuft, aber fachlich kaputt ist:

```bash
sudo systemctl stop helden-backup-onedrive.timer     # sonst holt die nächste Nacht den Stand zurück
sudo ls -1 /srv/helden/releases/
sudo -u helden ln -sfn /srv/helden/releases/<alter-stand> /srv/helden/app.new
sudo -u helden mv -Tf /srv/helden/app.new /srv/helden/app
sudo systemctl restart helden-app
```

**Die erste Zeile ist Pflicht.** Der nächtliche Deploy rollt `origin/main` aus; ein
Rollback ohne gestoppten Timer hält nur bis Mitternacht. Damit er dauerhaft wirkt,
muss `main` auf GitHub wieder auf einen guten Commit zeigen. Danach den Timer mit
`sudo systemctl start helden-backup-onedrive.timer` wieder einschalten. Für dev
sinngemäß mit `/srv/helden-dev`, `heldendev` und `helden-app-dev`.

Das Skript bewahrt die letzten drei Stände auf und löscht nie den gerade aktiven —
auch nicht nach einem Rollback auf einen älteren. Ein noch älterer Stand ist nur
über einen erneuten Deploy des passenden Commits zu bekommen.

### Erreichbarkeit prüfen

```bash
curl -s -o /dev/null -w 'HTTPS: %{http_code}\n' https://zeitenfall.de/
curl -s -o /dev/null -w 'SPA:   %{http_code}\n' https://zeitenfall.de/charakter/1
curl -s https://zeitenfall.de/api/me; echo
curl -sI https://zeitenfall.de/ | grep -i cf-ray     # belegt: läuft über Cloudflare
```

Erwartet: zweimal `200`, `{"error":"Nicht angemeldet"}` und eine `cf-ray`-Zeile. Die
Prüfungen laufen bewusst als GET — der SPA-Rückfall greift nur bei
`req.method === 'GET'`, ein `curl -I` (HEAD) auf eine Unterseite sähe fälschlich
nach einem Fehler aus.

Auf dem Server selbst, an Cloudflare vorbei (zeigt, ob Nginx und die Instanz stehen,
wenn von außen nichts geht):

```bash
curl -s -o /dev/null -w 'prod: %{http_code}\n' -H 'Host: zeitenfall.de'     http://127.0.0.1/
curl -s -o /dev/null -w 'dev:  %{http_code}\n' -H 'Host: dev.zeitenfall.de' http://127.0.0.1/
```

Beide Instanzen antworten auf unbekannte Pfade mit derselben `200` aus dem
SPA-Rückfall. Gleicher Code heißt also nicht gleiche Instanz; wer das prüfen will,
vergleicht den Inhalt: `curl -s -H 'Host: dev.zeitenfall.de' http://127.0.0.1/ | md5sum`
gegen `curl -s http://127.0.0.1:3002/ | md5sum`.

### Sicherungen

```bash
ls -lh /srv/helden/backups/                          # lokal
rclone lsl onedrive:Backups/zeitenfall-helden        # ausgelagert
du -h /srv/helden/data/helden.db                     # Größe der Datenbank

systemctl list-timers helden-backup-onedrive.timer --no-pager
sudo journalctl -u helden-backup-onedrive -n 20 --no-pager
/usr/local/bin/helden-backup-onedrive                # sofort auslagern
```

Wiederherstellen siehe Abschnitt „Sicherungen und Wiederherstellung". Die
dev-Instanz sichert nach `/srv/helden-dev/backups`, wird aber nicht ausgelagert: Ihre
Datenbank ist bewusst wegwerfbar.

### Tunnel und Zertifikat

Für `zeitenfall.de` gibt es **kein Zertifikat zu pflegen**: Cloudflare stellt es am
Rand aus und erneuert es selbst. Es deckt den Namen selbst und **eine**
Subdomain-Ebene ab (`www`, `dev`); `test.dev.zeitenfall.de` wäre nicht abgedeckt.
Zu pflegen ist der Tunnel:

```bash
systemctl status cloudflared --no-pager
sudo journalctl -u cloudflared -n 30 --no-pager
sudo apt-get update && sudo apt-get install --only-upgrade cloudflared
```

`cloudflared` kommt aus Cloudflares eigener Paketquelle. `unattended-upgrades` spielt
nur Ubuntu-Pakete ein, und die Unit startet mit `--no-autoupdate`: Aktualisiert wird
also nur mit der letzten Zeile oben, von Hand.

### Nginx

```bash
sudo nginx -t && sudo systemctl reload nginx     # nie ohne den Test davor
sudo tail -20 /var/log/nginx/error.log
```

Einträge mit `limiting requests … zone "helden_login"` (bzw. `helden_login_dev`)
sind **kein** Fehler, sondern die arbeitende Anmelde-Bremse.

Bestehende Vhost-Dateien **mit dem Editor ändern**, nie mit `tee` aus dieser
Anleitung neu schreiben. Die `tee`-Blöcke in Phase 6 sind für die
Erstinstallation; auf dem laufenden Server löschen sie, was seitdem dazugekommen
ist. Vorher eine Kopie außerhalb von `sites-enabled` ablegen, z. B.
`sudo cp /etc/nginx/sites-available/zeitenfall.de /root/zeitenfall.de.vor-<anlass>`.

### Konfiguration ändern

```bash
sudo nano /etc/helden-app.env                # bzw. /etc/helden-app-dev.env
sudo systemctl restart helden-app            # bzw. helden-app-dev
```

Es gibt keinen `.env`-Loader in der App — Änderungen greifen erst nach dem Neustart.

---

## Phase 1 — Node 22 installieren

Die App verlangt Node ≥ 22 (`engines` in der `package.json`), und wegen
`engine-strict=true` in der `.npmrc` bricht `npm ci` bei älteren Versionen ab,
statt nur zu warnen.

Auf einem Server mit weiteren Diensten wird das System-Node **nicht** angefasst.
Node 22 kommt parallel nach `/opt/node22`:

```bash
cd /tmp
curl -fsSLO https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt
TARBALL=$(grep -o 'node-v22\.[0-9.]*-linux-x64\.tar\.xz' SHASUMS256.txt | head -1)
curl -fsSLO "https://nodejs.org/dist/latest-v22.x/$TARBALL"
sha256sum --ignore-missing -c SHASUMS256.txt      # muss "OK" melden

sudo mkdir -p /opt/node22
sudo tar -xJf "$TARBALL" -C /opt/node22 --strip-components=1
/opt/node22/bin/node --version                    # v22.x.y
```

Das System-Node bleibt unberührt — `node --version` meldet weiterhin die alte
Version, und nichts anderes auf dem Server ändert sein Verhalten.

## Phase 2 — Nutzer und Verzeichnisse

```bash
sudo useradd --system --home-dir /srv/helden --shell /usr/sbin/nologin helden
sudo mkdir -p /srv/helden/{releases,data,backups,.cache}
sudo chown -R helden:helden /srv/helden
sudo chmod 750 /srv/helden
```

Ein Systemnutzer ohne Login-Shell: fällt die App aus, bleibt der Schaden auf ihr
eigenes Verzeichnis begrenzt.

## Phase 3 — Konfiguration hinterlegen

### Die beiden Erstpasswörter haben verschiedene Aufgaben

| | `GM_PASSWORD` | `ADMIN_PASSWORD` |
|---|---|---|
| Konto | `spielleiter` — die Spielleitung | das Konto der Betreiberin/des Betreibers |
| Wer erfährt es | einmalig die Spielleitung | niemand sonst |
| Lebensdauer | bis zur ersten Anmeldung | dauerhaft |
| Form | **sprechbare Passphrase** | **kryptisch** |

Spielerkonten legt die Spielleitung später in der App selbst an und vergibt dort
die Passwörter (`POST /admin/users`) — das läuft nie über den Betrieb.

Eine diktierbare Passphrase erzeugen:

```bash
WOERTER=(Amboss Anker Bernstein Birke Distel Dolch Drache Eiche Falke Feder Fjord
Flamme Garten Gerste Gletscher Hafen Hammer Harfe Heide Hirsch Honig Insel Kessel
Klinge Komet Krone Lanze Laterne Lawine Leuchte Linde Marmor Mondlicht Moos Nebel
Norden Otter Pfeil Quelle Rabe Reiter Riegel Ruder Rune Salbei Schatten Schiefer
Schmiede Segel Silber Sturm Tanne Tinte Turm Ufer Wacholder Walnuss Wanderer Weide
Wolke Zeder Zinne)

for i in 1 2 3; do
  echo "$(shuf -e "${WOERTER[@]}" -n 3 | paste -sd '-')-$(shuf -i 10-99 -n 1)"
done

openssl rand -base64 18        # das kryptische fuer das Betreiber-Konto
```

Ergibt etwa `Nebel-Schmiede-Rabe-47`: am Telefon diktierbar, ohne
`l`/`1`/`O`/`0`-Verwechslung. Rund 25 Bit Entropie — schwächer als 18 zufällige
Bytes, aber vertretbar, weil das Passwort nur ein Konto betrifft, nur bis zur
ersten Anmeldung gilt und das Nginx-Ratenlimit aus Phase 6 auf fünf Versuche pro
Minute bremst.

### Datei anlegen

Erst mit Platzhaltern, dann im Editor befüllen — ein direkt eingetipptes Passwort
landet mitsamt Heredoc im Klartext in `~/.bash_history`:

```bash
sudo tee /etc/helden-app.env >/dev/null <<'EOF'
NODE_ENV=production
PORT=3001
HOST=127.0.0.1
SECURE_COOKIES=1
HELDEN_DB=/srv/helden/data/helden.db
HELDEN_ASSETS_DB=/srv/helden/data/helden-assets.db
BACKUP_DIR=/srv/helden/backups
BACKUP_KEEP=14
BACKUP_INTERVAL_HOURS=24
BACKUP_ASSETS_KEEP=8
BACKUP_ASSETS_INTERVAL_HOURS=168
ASSETS_QUARANTAENE_TAGE=30
SESSION_TTL_DAYS=30
GM_PASSWORD=PLATZHALTER_GM
ADMIN_USER=PLATZHALTER_ADMIN_NAME
ADMIN_PASSWORD=PLATZHALTER_ADMIN
EOF

sudo nano /etc/helden-app.env      # beide Platzhalter ersetzen

sudo chown root:root /etc/helden-app.env
sudo chmod 600 /etc/helden-app.env
```

Keine Leerzeichen um das `=`, keine Anführungszeichen, kein `#` im Passwort —
systemd liest die Datei zeilenweise und behandelt `#` als Kommentarbeginn.

Kontrolle:

```bash
sudo ls -l /etc/helden-app.env                              # -rw------- root root
sudo sed -E 's/(PASSWORD=).*/\1***/' /etc/helden-app.env    # 15 Zeilen, geschwaerzt
sudo grep -c PLATZHALTER /etc/helden-app.env                # muss 0 sein
sudo grep -nE '^\s|\s=|=\s|"' /etc/helden-app.env           # muss leer bleiben
```

`600 root:root` ist ausreichend und zugleich das Strengste, was geht: systemd liest
`EnvironmentFile` als PID 1 — also als root, **bevor** es auf den Nutzer `helden`
herunterschaltet. Der Dienstnutzer braucht selbst kein Leserecht an der Datei.

Wozu die einzelnen Werte dienen:

- **`NODE_ENV=production`** schaltet den Entwickler-Umschalter „Ansehen als" ab
  (`DEV_VIEW_AS` in `server/src/routes.ts` ist sonst standardmäßig aktiv).
- **`HOST=127.0.0.1`** bindet die App nur an Loopback. Ohne die Zeile lauscht Node
  auf allen Schnittstellen (`::`), und im Heimnetz ist die App unter
  `http://<server>:3001` direkt erreichbar, an Nginx und Ratenlimit vorbei.
- **`SECURE_COOKIES=1`** gibt dem Sitzungs-Cookie das `Secure`-Flag. Zwingend,
  sobald HTTPS steht — ohne das reist der Sitzungsschlüssel notfalls im Klartext.
- **`GM_PASSWORD`** greift **nur beim allerersten Start** auf leerer Datenbank.
  Danach ist es wirkungslos; das Passwort wird dann in der App geändert. Also
  jetzt richtig setzen — der Standard `spielleiter/spielleiter` steht in der README
  und ist damit öffentlich bekannt.
- **`ADMIN_USER`/`ADMIN_PASSWORD`** legen ein zweites Spielleiter-Konto an (für
  dich als Betreiber, getrennt vom Konto der Spielleitung). Idempotent: ein
  bestehendes Konto wird nie zurückgesetzt.

Später kommen dazu:

- **`HELDEN_DEPLOY_DIR`** für den Deploy aus der App (Phase 11).
- **Wahlweise der Discord-Spiegel des Changelogs:** `DISCORD_CHANGELOG_WEBHOOK`
  (ohne ihn ist die Funktion ganz aus), zum Testen `DISCORD_CHANGELOG_DRYRUN=1` oder
  `DISCORD_CHANGELOG_TEST=1`. Was die Werte tun, steht oben in `server/src/discord.ts`.

Es gibt bewusst **keinen `.env`-Loader** in der App — die Variablen kommen
ausschließlich aus dieser Datei über systemd.

## Phase 4 — Code ausliefern

**Auf dem Windows-Rechner** (PowerShell, im Projektverzeichnis):

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
git archive --format=tar.gz -o "$env:TEMP\helden-$stamp.tar.gz" HEAD
scp "$env:TEMP\helden-$stamp.tar.gz" jonas@<server>:/tmp/      # aus dem Heimnetz
Write-Host "Stand: $stamp"
```

`git archive` statt `rsync` aus gutem Grund: es packt exakt die versionierten
Dateien. `node_modules`, `client/dist` und `*.db` fallen automatisch weg, weil sie
in der `.gitignore` stehen.

> **Niemals `node_modules` von Windows mitkopieren.** `better-sqlite3` ist ein
> nativer Baustein und liegt dort als Windows-Binary — auf Linux stürzt der Server
> beim Start ab. Deshalb wird auf dem Server frisch installiert.

Zu beachten: `git archive HEAD` liefert den **letzten Commit**, keine
uncommitteten Änderungen. Vor dem Ausliefern also committen.

**Auf dem Server** (`$STAMP` durch den ausgegebenen Wert ersetzen):

```bash
ARCHIV=$(ls -t /tmp/helden-*.tar.gz | head -1)
STAMP=$(basename "$ARCHIV" .tar.gz | sed 's/^helden-//')
echo "Stand: $STAMP"

sudo -u helden mkdir -p /srv/helden/releases/$STAMP
sudo -u helden tar -xzf "$ARCHIV" -C /srv/helden/releases/$STAMP
sudo ls /srv/helden/releases/$STAMP/package-lock.json      # Auspacken geglueckt?

sudo -H -u helden env PATH=/opt/node22/bin:/usr/bin:/bin \
  sh -c "cd /srv/helden/releases/$STAMP && npm ci"
sudo -H -u helden env PATH=/opt/node22/bin:/usr/bin:/bin \
  sh -c "cd /srv/helden/releases/$STAMP && npm run build"
```

Drei Feinheiten, die sonst Zeit kosten:

- **Das `cd` steckt _in_ der `sh -c`-Zeile**, nicht davor. `/srv/helden` ist
  `chmod 750` — ein gewöhnliches Konto kommt dort nicht hinein, das vorgelagerte
  `cd` scheiterte also, und npm liefe im falschen Verzeichnis.
- **`-H`** setzt `HOME` auf `/srv/helden`. Ohne das behält `sudo` das `HOME` des
  aufrufenden Nutzers, und npm scheitert beim Schreiben seines Caches.
- **`env PATH=/opt/node22/bin:…`** wählt Node 22. Fehlt es, bricht `npm ci` sofort
  mit `EBADENGINE` ab, weil `engine-strict=true` in der `.npmrc` steht.

`npm run build` erzeugt `client/dist`. Der Build braucht rund 1 GB Arbeitsspeicher
und läuft einmal beim Deployment — **nicht** bei jedem Dienststart. Das
Wurzel-Skript `npm start` würde beides zusammen tun; für den Dauerbetrieb ist das
falsch, deshalb startet die systemd-Unit unten nur den Server.

## Phase 5 — systemd-Unit

```bash
sudo tee /etc/systemd/system/helden-app.service >/dev/null <<'EOF'
[Unit]
Description=Zeitenfall Heldenverwaltung
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=helden
Group=helden
WorkingDirectory=/srv/helden/app
Environment=PATH=/opt/node22/bin:/usr/bin:/bin
Environment=XDG_CACHE_HOME=/srv/helden/.cache
EnvironmentFile=/etc/helden-app.env
ExecStart=/srv/helden/app/node_modules/.bin/tsx server/src/index.ts
SuccessExitStatus=143
Restart=always
RestartSec=5

NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
ReadWritePaths=/srv/helden/data /srv/helden/backups /srv/helden/.cache

[Install]
WantedBy=multi-user.target
EOF
```

Zur Erklärung der weniger offensichtlichen Zeilen:

- **`ExecStart` ruft `tsx` direkt auf**, nicht `npm run start`. Der Server läuft als
  TypeScript über `tsx` — es gibt keinen Kompilierschritt. Der direkte Aufruf spart
  einen npm-Wrapperprozess, sodass systemd den echten Server überwacht.
- **`Environment=PATH=/opt/node22/bin:…`** ist der Kern der parallelen Installation:
  die `tsx`-Startdatei beginnt mit `#!/usr/bin/env node` und findet so das Node 22,
  während der Rest des Systems weiter das alte Node sieht.
- **`ProtectSystem=strict`** macht das gesamte Dateisystem schreibgeschützt, außer
  den unter `ReadWritePaths` genannten Pfaden. Die App schreibt ausschließlich in
  Datenbank und Sicherungen — der Code bleibt zur Laufzeit unveränderlich.

Jetzt den ersten Stand aktivieren und starten (`$STAMP` ist noch aus Phase 4
gesetzt — in einer neuen Sitzung vorher erneut belegen):

```bash
sudo -u helden ln -sfn /srv/helden/releases/$STAMP /srv/helden/app.new
sudo -u helden mv -Tf /srv/helden/app.new /srv/helden/app

sudo systemctl daemon-reload
sudo systemctl enable --now helden-app
```

Der Umweg über `app.new` + `mv -T` tauscht den Symlink in einem Rutsch — es gibt
keinen Moment, in dem `app` ins Leere zeigt.

**Prüfen, bevor es weitergeht:**

```bash
systemctl status helden-app --no-pager
journalctl -u helden-app -n 40 --no-pager

curl -s -o /dev/null -w 'Startseite:  %{http_code}\n' http://127.0.0.1:3001/
curl -s -o /dev/null -w 'SPA-Route:   %{http_code}\n' http://127.0.0.1:3001/charakter/1
curl -s                                            http://127.0.0.1:3001/api/me
```

Erwartet: zweimal `200` und `{"error":"Nicht angemeldet"}`. Die Prüfungen laufen
bewusst als GET — der SPA-Rückfall in `server/src/index.ts` greift nur bei
`req.method === 'GET'`, ein `curl -I` (HEAD) auf eine Unterseite liefe daher ins
Leere und sähe fälschlich nach einem Fehler aus.

Im Log müssen beim ersten Start diese Zeilen stehen:

```
Talent-Katalog geladen: … Einträge
Sprachen-Katalog geladen: … Einträge
Spielleiter-Konto angelegt: …
Liefere gebauten Client aus client/dist aus
Helden-App Server läuft auf http://localhost:3001
```

Der Seed läuft automatisch bei jedem Start und ist idempotent — ein separater
`npm run seed`-Schritt ist beim Deployment nicht nötig.

> **Wenn der Dienst mit `EACCES` oder `EROFS` abbricht:** dann will ein Werkzeug an
> eine Stelle schreiben, die `ProtectSystem=strict` sperrt. Fehlenden Pfad aus dem
> Journal ablesen und zu `ReadWritePaths` hinzufügen; im Zweifel ersatzweise
> `ReadWritePaths=/srv/helden`.

## Phase 6 — Nginx

Nginx hört für die App **nur auf `127.0.0.1:80`**: Dorthin liefert der Tunnel
(Phase 7), von außen kommt nichts direkt an. TLS gibt es auf dieser Strecke nicht,
das übernimmt Cloudflare.

### 6a — Bausteine im `http`-Kontext

Ratenbegrenzung fürs Anmelden — muss in den `http`-Kontext, also in ein eigenes
File unter `conf.d/`, **nicht** in den Server-Block. Zwei getrennte Eimer, damit
ein Ansturm auf die dev-Anmeldung keine Spieler aus der Produktion aussperrt:

```bash
sudo tee /etc/nginx/conf.d/helden-ratelimit.conf >/dev/null <<'EOF'
limit_req_zone $binary_remote_addr zone=helden_login:10m rate=5r/m;
limit_req_zone $binary_remote_addr zone=helden_login_dev:10m rate=5r/m;
EOF
```

Die WebSocket-Weiche gehört ebenfalls in den `http`-Kontext. Ohne sie bleibt eine
`Upgrade`-Anfrage eine gewöhnliche HTTP-Anfrage, und der Chat (`/ws/groups/...`)
hängt beim Client dauerhaft auf „Verbinde …", weil `server.on('upgrade', …)` in
`server/src/ws.ts` nie erreicht wird — unabhängig von Cloudflare, das reicht die
Upgrade-Anfrage anstandslos durch:

```bash
sudo tee /etc/nginx/conf.d/helden-websocket-map.conf >/dev/null <<'EOF'
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
EOF
```

### 6b — Gemeinsame Proxy-Kopfzeilen

Die Kopfzeilen einmal zentral, für beide Instanzen. **Ohne `proxy_pass`**: Jeder
Vhost nennt seinen Port selbst.

```bash
sudo tee /etc/nginx/snippets/helden-proxy-headers.conf >/dev/null <<'EOF'
proxy_http_version 1.1;
proxy_set_header Host              $host;
proxy_set_header X-Real-IP         $remote_addr;
proxy_set_header X-Forwarded-For   $remote_addr;
proxy_set_header X-Forwarded-Proto https;
proxy_set_header Upgrade           $http_upgrade;
proxy_set_header Connection        $connection_upgrade;
EOF
```

- **`X-Forwarded-For` wird überschrieben, nicht angehängt.** `real_ip` im Vhost hat
  `$remote_addr` zu diesem Zeitpunkt schon auf die echte Besucheradresse gesetzt,
  und Express liest unter `trust proxy = 1` den letzten Eintrag der Kette. So steht
  dort genau ein Eintrag, immer der richtige.
- **`X-Forwarded-Proto https` ist fest.** Tunnel → Nginx ist Klartext, außen ist es
  immer HTTPS. Mit `$scheme` hielte die App jede Anfrage für unverschlüsselt.
- **`Connection $connection_upgrade`** verändert gewöhnliche Anfragen nicht — die
  Map liefert dafür `close`. Ein eigener `/ws/`-Location-Block ist deshalb nicht
  nötig, `location /` reicht. Auch `proxy_read_timeout` bleibt dafür bei 60 s: Der
  Server pingt alle 30 s, die Verbindung gilt also nie als still.

> **Nicht `snippets/helden-proxy.conf` verwenden.** Auf dem laufenden Server liegt
> diese Datei aus der Zeit vor dem Tunnel noch herum. Sie setzt `proxy_pass` fest auf
> Port 3001 (die Produktion) und `X-Forwarded-Proto $scheme`. Kein Vhost bindet sie
> mehr ein. In einen dev-Block eingebunden, schickte sie dessen Anfragen an die
> Produktion.

### 6c — Auffangserver für den Tunnel

```bash
sudo tee /etc/nginx/sites-available/00-tunnel-default >/dev/null <<'EOF'
server {
    listen 127.0.0.1:80 default_server;
    server_name _;
    return 444;
}
EOF
```

`default_server` ist eine Eigenschaft des **Adress-Port-Paars**, nicht des Ports. Das
`listen 80 default_server` aus `sites-available/default` gilt deshalb nicht für
`127.0.0.1:80`. Ohne diesen Block spränge dort der alphabetisch erste Vhost ein —
heute wäre das `dev.zeitenfall.de`, und jede Anfrage mit unbekanntem Namen landete
auf der Entwicklungsinstanz. `return 444` schließt die Verbindung ohne Antwort.

### 6d — Der Vhost der Produktion

```bash
sudo tee /etc/nginx/sites-available/zeitenfall.de >/dev/null <<'EOF'
# Nur über den Cloudflare-Tunnel erreichbar, daher 127.0.0.1 und kein TLS.
server {
    listen 127.0.0.1:80;
    server_name zeitenfall.de;

    # Porträt-Upload erlaubt 3 MB; der Nginx-Standard von 1 MB
    # ließe ihn mit HTTP 413 scheitern.
    client_max_body_size 5M;

    # Die echte Besucheradresse steht in CF-Connecting-IP. Vertraut wird nur
    # dem lokalen Gegenüber, also cloudflared.
    set_real_ip_from 127.0.0.1;
    set_real_ip_from ::1;
    real_ip_header CF-Connecting-IP;

    # Rückfall, falls "Always Use HTTPS" in der Zone je abgeschaltet wird.
    if ($http_x_forwarded_proto = "http") { return 301 https://$host$request_uri; }

    # Nur die Anmeldung wird gebremst, nicht die ganze App.
    location = /api/login {
        limit_req zone=helden_login burst=3 nodelay;
        limit_req_status 429;
        include snippets/helden-proxy-headers.conf;
        proxy_pass http://127.0.0.1:3001;
    }

    # Weltkarten-Bilder: die App nimmt bis 100 MB an (KARTENBILD_MAX_MB in
    # shared/src/weltkarte.ts) und zerlegt das Bild danach in Kacheln, was
    # länger dauern kann als die 60 s Nginx-Standard. Siehe 6e.
    location ~ ^/api/weltkarte/karten/[0-9]+/(bild|planbild)$ {
        client_max_body_size 110M;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
        include snippets/helden-proxy-headers.conf;
        proxy_pass http://127.0.0.1:3001;
    }

    location / {
        include snippets/helden-proxy-headers.conf;
        proxy_pass http://127.0.0.1:3001;
    }
}

server {
    listen 127.0.0.1:80;
    server_name www.zeitenfall.de;
    return 301 https://zeitenfall.de$request_uri;
}
EOF

sudo ln -s /etc/nginx/sites-available/00-tunnel-default /etc/nginx/sites-enabled/
sudo ln -s /etc/nginx/sites-available/zeitenfall.de /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Die `set_real_ip_from`-Regeln stehen bewusst **pro Vhost** und nicht in `conf.d`,
damit sie nicht auch für andere Dienste auf derselben Maschine gelten. Ohne sie sähe
die Ratenbegrenzung hinter dem Tunnel nur `127.0.0.1`, und alle Besucher teilten sich
ein Budget von fünf Anmeldungen pro Minute.

Test, bevor der Tunnel dazukommt:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: zeitenfall.de' http://127.0.0.1/
```

Erwartet: `200`.

### 6e — Weltkarten-Uploads: Größe und Zeit für zwei Adressen

Ein Kartenbild durchläuft drei Stationen, und jede hat eigene Grenzen:

| Station | Größe | Zeit bis zur Antwort |
|---|---|---|
| Cloudflare (Free-Tarif) | 100 MB, darüber `413` | 125 s, darüber `524` |
| Nginx, allgemein | 5 MB (`client_max_body_size 5M`), darüber `413` | 60 s, darüber `504` |
| Nginx, Weltkarten-Block | 110 MB | 300 s |
| App | 100 MB (`KARTENBILD_MAX_MB`) | — |

Die App antwortet erst, wenn sie das Bild in Kacheln zerlegt hat; ein großer
Kontinent braucht dafür auf dem Server eine Weile. Der `location ~`-Block hebt die
Grenzen deshalb **nur** für `PUT /api/weltkarte/karten/<nr>/bild` und `…/planbild`
an. Alle anderen Adressen behalten die 5 MB. Ein paar Details dazu:

- Ein Regex-Block (`~`) schlägt den Präfix-Block `location /`, egal wo er in der
  Datei steht. `location = /api/login` gewinnt als exakter Treffer ohnehin.
- Der Regex prüft nur den Pfad, die Abfrage (`?gruppe=…`) stört also nicht.
- Im Block stehen dieselben zwei Zeilen wie in `location /` derselben Datei:
  `include snippets/helden-proxy-headers.conf;` und **der Port dieser Instanz**.
- **Die Cloudflare-Grenzen hebt Nginx nicht auf.** Praktisch gelten damit knapp
  unter 100 MB (die App erlaubt 100 MiB, also gut 104,8 Mio. Byte) und rund zwei
  Minuten. Dauert das Zerlegen länger, endet der Upload trotz der 300 s mit `524`.

**Nachrüsten auf dem laufenden Server** — für jeden Vhost einzeln, die Datei
bearbeiten statt neu schreiben:

```bash
sudo cp /etc/nginx/sites-available/dev.zeitenfall.de /root/dev.zeitenfall.de.vor-weltkarte
sudo nano /etc/nginx/sites-available/dev.zeitenfall.de
```

Über der Zeile `location / {` den Weltkarten-Block aus 6d einfügen, mit dem Port
dieser Datei (`3002` für dev, `3001` für `zeitenfall.de`). Dann:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

Prüfen, ohne Anmeldung, auf dem Server:

```bash
head -c 20M /dev/zero > /tmp/test.bin
curl -s -o /dev/null -w '%{http_code}\n' -X PUT -H 'Host: dev.zeitenfall.de' \
     -H 'Content-Type: image/png' --data-binary @/tmp/test.bin \
     http://127.0.0.1/api/weltkarte/karten/1/bild
rm /tmp/test.bin
```

`413` heißt: Nginx blockt noch, der Block greift nicht. `401` heißt: Die Anfrage ist
an Nginx vorbei bei der App angekommen, die mangels Anmeldung ablehnt. Für die
Produktion dasselbe mit `Host: zeitenfall.de`.

## Phase 7 — Cloudflare: Zone, Tunnel, DNS

### 7a — Die Zone

Die Domain bleibt beim Registrar; nur die Nameserver zeigen auf Cloudflare
(Free-Tarif). Danach entsteht jeder DNS-Eintrag in Cloudflare. Einstellungen der
Zone, die für die App zählen:

| Einstellung | Wert | Warum |
|---|---|---|
| Always Use HTTPS | an | Sonst käme ein `http://`-Aufruf im Klartext durch; der Browser verwirft dann das `Secure`-Cookie, und die Anmeldung scheitert **ohne Fehlermeldung**. Der Rückfall im Vhost greift erst nach einer Runde durch den Tunnel. |
| Minimum TLS Version | 1.2 | — |
| Bot Fight Mode | aus | Eingeschaltet beantwortet er die `/api/*`-Aufrufe der App mit einer Challenge, die eine `fetch`-Anfrage nicht lösen kann. |
| Benachrichtigung „Tunnel Health" | per Mail | Meldet, wenn der Tunnel abreißt. |

### 7b — `cloudflared` installieren

Die Paketquelle nach Cloudflares Anleitung auf [pkg.cloudflare.com](https://pkg.cloudflare.com/)
für Ubuntu einrichten (landet als `/etc/apt/sources.list.d/cloudflared.list`, Schlüssel
unter `/usr/share/keyrings/cloudflare-main.gpg`), dann:

```bash
sudo apt-get update && sudo apt-get install cloudflared
```

### 7c — Tunnel anlegen

Die Verwaltungsbefehle laufen als `jonas`, **ohne** `sudo` — der Kontoschlüssel
gehört nicht root und wird nur zum Verwalten gebraucht, nicht im Betrieb:

```bash
cloudflared tunnel login                  # Browser-Anmeldung, legt ~/.cloudflared/cert.pem ab
cloudflared tunnel create zeitenfall      # nennt die <UUID>, legt ~/.cloudflared/<UUID>.json ab
cloudflared tunnel route dns zeitenfall zeitenfall.de
cloudflared tunnel route dns zeitenfall www.zeitenfall.de
```

`route dns` legt jeweils einen proxied CNAME auf `<UUID>.cfargotunnel.com` an. Am
Namen selbst (ohne Subdomain) funktioniert das über CNAME-Flattening.

Die Zugangsdatei des Tunnels wandert nach `/etc/cloudflared`, `cert.pem` bleibt bei
`jonas`:

```bash
sudo mkdir -p /etc/cloudflared
sudo install -m 600 -o root -g root ~/.cloudflared/<UUID>.json /etc/cloudflared/

sudo tee /etc/cloudflared/config.yml >/dev/null <<'EOF'
tunnel: <UUID>
credentials-file: /etc/cloudflared/<UUID>.json

# Alle Namen landen beim selben lokalen Nginx; der unterscheidet sie am Host-Kopf,
# den cloudflared unverändert durchreicht.
ingress:
  - hostname: zeitenfall.de
    service: http://127.0.0.1:80
  - hostname: www.zeitenfall.de
    service: http://127.0.0.1:80
  # Auffangregel ist Pflicht, ohne sie startet cloudflared nicht.
  - service: http_status:404
EOF
```

**Kein `httpHostHeader` setzen.** Es überschriebe genau den `Host`-Kopf, an dem Nginx
die Namen auseinanderhält, und alle Namen fielen auf einen Vhost zusammen.

Als Dienst einrichten, mit Neustart auch nach einem sauberen Ausstieg:

```bash
sudo cloudflared service install
sudo mkdir -p /etc/systemd/system/cloudflared.service.d
sudo tee /etc/systemd/system/cloudflared.service.d/restart.conf >/dev/null <<'EOF'
[Service]
Restart=always
RestartSec=5
EOF
sudo systemctl daemon-reload && sudo systemctl restart cloudflared
```

Die mitgelieferte Unit setzt `Restart=on-failure`; ein Ausstieg mit Code 0 führte dann
zu **keinem** Neustart. Der Tunnel ist aber der einzige Weg aus dem Internet zur App.

Prüfen:

```bash
systemctl status cloudflared --no-pager
curl -s -o /dev/null -w 'HTTPS: %{http_code}\n' https://zeitenfall.de/
curl -s -o /dev/null -w 'HTTP:  %{http_code}\n' http://zeitenfall.de/
```

Erwartet: `200` über HTTPS, `301` über HTTP (Always Use HTTPS).

## Phase 8 — Freigabe

1. **Anmelden** auf `https://zeitenfall.de` als `spielleiter` mit dem
   gesetzten `GM_PASSWORD` — und als Betreiber-Konto mit dem `ADMIN_PASSWORD`
   gegenprüfen.

2. **Porträt-Upload mit einem Bild von 1–3 MB testen.** Der eigentliche Prüfstein
   für `client_max_body_size 5M`: die App erlaubt bis 3 MB, Nginx riegelt ohne die
   Zeile bei 1 MB mit `413` ab. Ein kleines Testbild fände den Fehler nicht.

3. **Sicherung prüfen** — nach dem ersten Start muss eine Datei existieren:
   ```bash
   sudo ls -l /srv/helden/backups/
   ```

4. **Neustart-Festigkeit prüfen**:
   ```bash
   sudo systemctl restart helden-app && sleep 4 && systemctl is-active helden-app
   sudo journalctl -u helden-app -n 8 --no-pager
   ```
   Im Log muss beim Stoppen `Deactivated successfully` stehen. Erscheint stattdessen
   `Failed with result 'exit-code'` mit `status=143`, fehlt `SuccessExitStatus=143`
   in der Unit: 143 ist `128+15`, also das SIGTERM, mit dem systemd selbst
   beendet hat — `tsx` reicht es als Rückgabewert durch.

### Umgang mit den Erstpasswörtern

`GM_PASSWORD` ist nach dem ersten Seed **wirkungslos** — es wird nur gelesen, wenn
die Benutzertabelle leer ist. `ADMIN_USER`/`ADMIN_PASSWORD` werden bei jedem Start
gelesen, sind aber idempotent: ein bestehendes Konto wird nie zurückgesetzt.

Daraus folgen zwei gangbare Wege:

- **Stehenlassen** — dann legt ein Neustart das Betreiber-Konto automatisch wieder
  an, falls es je verlorengeht. Preis: Wird ein Passwort später *in der App*
  geändert, ist der Wert in der Datei still veraltet.
- **Entfernen**, sobald beide Anmeldungen bestätigt sind. Dann alle drei Zeilen
  zusammen — `ADMIN_USER` ohne `ADMIN_PASSWORD` erzeugt bei jedem Start eine Warnung:
  ```bash
  sudo sed -i '/^GM_PASSWORD=/d; /^ADMIN_USER=/d; /^ADMIN_PASSWORD=/d' /etc/helden-app.env
  sudo systemctl restart helden-app
  ```

Unabhängig davon: Der Seed schreibt das GM-Passwort beim ersten Start **im Klartext
ins Journal**. Bei der Übergabe an die Spielleitung deshalb klar dazusagen, dass es
sofort zu ändern ist — es ist ein Transportgeheimnis, keine Dauerlösung.

---

## Phase 9 — Updates direkt aus Git

Phase 4 hat den Code vom Arbeitsrechner hochgeladen — das funktioniert auch ohne
GitHub-Zugriff des Servers und ist deshalb als Erstinstallation dokumentiert. Für
den laufenden Betrieb ist ein Klon auf dem Server bequemer: Updates werden damit
zu einem einzigen Befehl.

### Einmalig: klonen

```bash
sudo -H -u helden git clone https://github.com/ItsADom/zeitenfall-helden-app.git /srv/helden/repo
sudo -H -u helden git -C /srv/helden/repo log --oneline -3
```

Bei einem öffentlichen Repo genügt HTTPS ohne Anmeldung — kein SSH-Schlüssel nötig.
Wird das Repo später privat, ist ein **Deploy Key** (Repo → Settings → Deploy keys,
nur lesend, nur dieses Repo) die richtige Wahl; ein kontoweiter SSH-Schlüssel gäbe
dem Server Zugriff auf alles.

Der Klon liegt bewusst **neben** den Releases. Ausgerollt wird weiterhin über
`git archive` in ein frisches Verzeichnis: so bleibt `/srv/helden/app` frei von
`.git`, und der atomare Symlink-Wechsel funktioniert unverändert.

### Das Deploy-Skript

Das Skript liegt im Repo als `scripts/helden-deploy` und rollt **beide** Instanzen
aus. Installieren:

```bash
sudo install -m 755 -o root -g root /srv/helden/repo/scripts/helden-deploy /usr/local/bin/
sudo bash -n /usr/local/bin/helden-deploy && echo "Syntax in Ordnung"
```

Sobald auch die dev-Instanz steht, übernimmt `scripts/install.sh` diesen Schritt
(Phase 11); es sichert eine abweichende vorige Fassung als `helden-deploy.bak`. Ein
gewöhnlicher Deploy verteilt das Skript **nicht** — wer es im Repo ändert, muss es
auf dem Server neu installieren.

Ab dann ist ein Update ein Befehl — der Arbeitsrechner wird dafür nicht mehr
gebraucht:

```bash
sudo helden-deploy prod
```

Das erste Argument wählt die Instanz, sonst ist der Ablauf identisch:

| | `prod` | `dev` |
|---|---|---|
| Basisverzeichnis | `/srv/helden` | `/srv/helden-dev` |
| Dienstnutzer | `helden` | `heldendev` |
| Unit | `helden-app.service` | `helden-app-dev.service` |
| Standard-Branch | `main` | `develop` |

Was das Skript tut, der Reihe nach:

1. `git fetch --prune origin` im Klon der Instanz.
2. **Gleichstand prüfen:** Steht der Commit von `origin/<branch>` schon im aktiven
   Release, endet es mit Exit 0, bevor irgendetwas gebaut wird. `FORCE=1` baut
   trotzdem.
3. `checkout -B <branch> origin/<branch>`.
4. Release-Namen bilden: Zeitstempel plus Commit-Kurzhash.
5. `git archive` des Commits ins neue Release-Verzeichnis.
6. `npm ci` und `npm run build` **im neuen Verzeichnis**.
7. `helden.db` nach `backups/vor-deploy-<Stand>.db` sichern und die Kopie prüfen. Scheitert
   das, bricht das Skript ab, der laufende Stand bleibt. Die letzten fünf bleiben liegen.
8. Symlink tauschen (`app.new`, dann `mv -T`), Dienst neu starten.
9. Prüfen, ob die Anwendung wirklich antwortet: `/api/health` fünfmal hintereinander vom
   selben Prozess, dazu die Oberfläche. Höchstens zwei Minuten lang.
10. Antwortet sie nicht: zurück auf den vorigen Stand, Exit 1.
11. Alte Stände aufräumen, die letzten drei bleiben.

Rechne mit 5–10 Minuten: `npm ci` installiert neu und übersetzt `better-sqlite3`.
Jeder Schritt, der Dateien der Instanz anfasst, läuft als deren Dienstnutzer mit
Node 22 im `PATH` (`sudo -H -u <nutzer> env PATH=/opt/node22/bin:… sh -c "…"`),
nur `systemctl restart` als root. Das Skript prüft deshalb gleich zu Beginn, dass es
als root läuft.

Die Entwurfsentscheidungen, die den Unterschied machen:

- **Gebaut wird im neuen Verzeichnis, umgeschaltet erst danach.** Scheitert `npm ci`
  oder der Build, bricht das Skript wegen `set -e` ab — und `app` zeigt
  unverändert auf den laufenden Stand. Ein halb ausgerolltes Deployment kann es
  nicht geben. Auch eine abgerissene SSH-Verbindung schadet deshalb nicht.
- **`checkout -B $BRANCH origin/$BRANCH`** verwirft lokale Abweichungen im Klon
  bewusst. Auf einem Deployment-Server ist der Klon ein Spiegel, keine Werkstatt.
- **Der Stand-Name enthält den Commit-Hash** (`20260807-213849-9874c95`) — am
  Verzeichnisnamen ist damit ablesbar, welcher Commit läuft, und der
  Gleichstand-Test braucht nichts weiter.
- **Jede Ausgabezeile trägt die Instanz** (`→ [dev] …`), damit im Journal der
  nächtlichen Kette erkennbar bleibt, welcher Lauf spricht.

Zwei Grenzen, die man kennen muss:

- **Zurückgeschaltet wird der Code, nie die Datenbank.** Älterer Code läuft auf einer
  schon migrierten Datenbank; ein automatisches Zurückspielen würde wegwerfen, was
  seither eingetragen wurde. Wo die Kopie von vor dem Ausrollen liegt, steht in der
  letzten Zeile der Ausgabe. Sie enthält nur `helden.db`, nicht die Bilder, und geht
  nicht nach OneDrive.
- **Geprüft wird nur, ob die Anwendung stabil antwortet.** Was erst später oder nur
  fachlich scheitert, gilt dem Skript als Erfolg.

Ein Commit, der nicht gestartet ist, steht in `/srv/helden/deploy-gescheitert`. Die
nächtliche Kette überspringt ihn, bis es einen neuen gibt; ein Anstoß aus der App oder
`FORCE=1` versucht es erneut. In der App steht der Fehlschlag unter **Verwaltung →
Wartung**.

`scripts/helden-deploy.test.sh` spielt das alles gegen einen nachgebauten Server durch
und läuft auf GitHub bei jedem Push mit.

`/srv/helden/deploy.sh` aus früheren Fassungen dieser Anleitung ist abgelöst. Auf dem
Server steht dort nur noch ein Stub, der auf `helden-deploy` verweist und mit
Exit 1 endet.

## Phase 10 — Zweite Instanz für `develop`

Unter `dev.zeitenfall.de` läuft der Stand von `develop`, damit Neues öffentlich
ausprobiert werden kann, bevor es nach `main` geht. Dieselbe Bauart wie die
Produktion, aber mit eigenem Dienstnutzer, eigener Datenbank und eigenen Konten.

### Nutzer und Verzeichnisse

```bash
sudo useradd --system --home-dir /srv/helden-dev --shell /usr/sbin/nologin heldendev
sudo mkdir -p /srv/helden-dev/{releases,data,backups,.cache}
sudo chown -R heldendev:heldendev /srv/helden-dev
sudo chmod 750 /srv/helden-dev
```

**Ein eigener Dienstnutzer, nicht `helden`.** `ProtectSystem=strict` begrenzt nur das
Schreiben. Liefe dev unter `helden`, könnte der dev-Prozess die Produktionsdatenbank
weiterhin **lesen**. `heldendev` kommt in `/srv/helden` (`chmod 750`) nicht hinein.

### Umgebungsdatei

Wie in Phase 3, erst mit Platzhaltern, dann im Editor befüllen:

```bash
sudo tee /etc/helden-app-dev.env >/dev/null <<'EOF'
NODE_ENV=development
PORT=3002
HOST=127.0.0.1
SECURE_COOKIES=1
HELDEN_DB=/srv/helden-dev/data/helden.db
HELDEN_ASSETS_DB=/srv/helden-dev/data/helden-assets.db
BACKUP_DIR=/srv/helden-dev/backups
BACKUP_KEEP=14
BACKUP_INTERVAL_HOURS=24
BACKUP_ASSETS_KEEP=8
BACKUP_ASSETS_INTERVAL_HOURS=168
SESSION_TTL_DAYS=7
DISCORD_CHANGELOG_DRYRUN=1
GM_PASSWORD=PLATZHALTER_GM
ADMIN_USER=PLATZHALTER_ADMIN_NAME
ADMIN_PASSWORD=PLATZHALTER_ADMIN
EOF

sudo nano /etc/helden-app-dev.env      # Platzhalter ersetzen
sudo chown root:root /etc/helden-app-dev.env
sudo chmod 600 /etc/helden-app-dev.env
```

Die Abweichungen von der Produktion:

- **`NODE_ENV=development`** lässt den Umschalter „Ansehen als" an — auf der
  Testinstanz gewollt.
- **`HELDEN_NEUIGKEITEN_ENTWURF=1`** (optional) zeigt den „Was ist neu"-Dialog schon vor dem
  Release. Auf dem Produktivserver nicht setzen: dort gibt ihn die Versionsnummer frei.
- **Kein `DISCORD_CHANGELOG_WEBHOOK`, dazu `DISCORD_CHANGELOG_DRYRUN=1`.** Sonst könnte
  die dev-Instanz Changelog-Einträge aus `develop` vorab in den Kanal posten.
- **Eigene Konten.** Die Datenbanken sind getrennt; `ADMIN_USER`/`ADMIN_PASSWORD`
  legen das Betreiber-Konto auch hier an, überschreiben aber nie ein bestehendes
  Passwort. Ein Passwortwechsel in der Produktion zieht auf dev also nicht nach.
- **Auch hier ein starkes `GM_PASSWORD`:** Die Instanz ist öffentlich erreichbar.
- **Wahlweise `RESTRICT_TO_ROLES=gm,admin`:** Dann kommen nur Spielleitung und Admins
  hinein (`server/src/accessGate.ts`). Gelesen wird der Wert beim Start.

### Unit

Eine Kopie der Produktions-Unit mit den Werten der dev-Instanz:

```bash
sudo sed -e 's/^Description=.*/Description=Zeitenfall Heldenverwaltung (dev)/' \
         -e 's/^User=helden$/User=heldendev/' -e 's/^Group=helden$/Group=heldendev/' \
         -e 's#/srv/helden/#/srv/helden-dev/#g' \
         -e 's#/etc/helden-app\.env#/etc/helden-app-dev.env#' \
         /etc/systemd/system/helden-app.service \
  | sudo tee /etc/systemd/system/helden-app-dev.service >/dev/null

diff /etc/systemd/system/helden-app.service /etc/systemd/system/helden-app-dev.service
sudo systemctl daemon-reload
sudo systemctl enable helden-app-dev
```

Der `diff` muss genau acht Zeilen nennen: `Description`, `User`, `Group`,
`WorkingDirectory`, `XDG_CACHE_HOME`, `EnvironmentFile`, `ExecStart` und
`ReadWritePaths`. Gestartet wird noch nicht — es gibt ja noch keinen Stand.

### Klon und erster Stand

```bash
sudo -H -u heldendev git clone https://github.com/ItsADom/zeitenfall-helden-app.git /srv/helden-dev/repo
sudo helden-deploy dev
curl -s -o /dev/null -w 'dev: %{http_code}\n' http://127.0.0.1:3002/
```

Erwartet: `200`.

### Nginx und Tunnel

Der Vhost hat dieselbe Form wie der der Produktion, mit eigenem Port und eigenem
Eimer für die Anmelde-Bremse:

```bash
sudo tee /etc/nginx/sites-available/dev.zeitenfall.de >/dev/null <<'EOF'
# Instanz auf develop. Gleiche Form wie der Produktions-Vhost, aber eigener
# Port und eigener Eimer für die Ratenbegrenzung.
server {
    listen 127.0.0.1:80;
    server_name dev.zeitenfall.de;

    client_max_body_size 5M;

    set_real_ip_from 127.0.0.1;
    set_real_ip_from ::1;
    real_ip_header CF-Connecting-IP;

    if ($http_x_forwarded_proto = "http") { return 301 https://$host$request_uri; }

    location = /api/login {
        limit_req zone=helden_login_dev burst=3 nodelay;
        limit_req_status 429;
        include snippets/helden-proxy-headers.conf;
        proxy_pass http://127.0.0.1:3002;
    }

    # Weltkarten-Bilder, siehe Phase 6e.
    location ~ ^/api/weltkarte/karten/[0-9]+/(bild|planbild)$ {
        client_max_body_size 110M;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
        include snippets/helden-proxy-headers.conf;
        proxy_pass http://127.0.0.1:3002;
    }

    location / {
        include snippets/helden-proxy-headers.conf;
        proxy_pass http://127.0.0.1:3002;
    }
}
EOF

sudo ln -s /etc/nginx/sites-available/dev.zeitenfall.de /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Im Tunnel den Namen ergänzen: in `/etc/cloudflared/config.yml` **vor** der
Auffangregel

```yaml
  - hostname: dev.zeitenfall.de
    service: http://127.0.0.1:80
```

eintragen, dann den DNS-Eintrag anlegen (als `jonas`, ohne `sudo`) und den Tunnel
neu starten:

```bash
cloudflared tunnel route dns zeitenfall dev.zeitenfall.de
sudo systemctl restart cloudflared
curl -s -o /dev/null -w 'dev: %{http_code}\n' https://dev.zeitenfall.de/
```

## Phase 11 — Deploy aus der App

Ein angemeldeter Admin kann unter **Verwaltung → Wartung** den neuesten Stand des
Branches ausrollen, der der eigenen Instanz zugeordnet ist (`zeitenfall.de` →
`main`, `dev.zeitenfall.de` → `develop`). Welcher Branch das ist, steht auf dem
Server fest und lässt sich aus der App nicht wählen.

Die Kette: Die App legt eine Anforderung in ihr Steuerverzeichnis
(`/srv/helden/deploy/` bzw. `/srv/helden-dev/deploy/`). Eine Path-Unit
(`helden-deploy-trigger@helden.path` bzw. `@helden-dev.path`) bemerkt sie und startet
als root `helden-deploy-trigger`, das `helden-deploy` aufruft und den Fortschritt
zurückmeldet. Der Umweg über eine Datei ist nötig, weil `helden-app.service` mit
`NoNewPrivileges=true` läuft: Für diesen Prozess ist das setuid-Bit von `sudo`
wirkungslos, ein `sudoers`-Eintrag griffe nicht.

Die Dateien liegen unter `scripts/`. `install.sh` setzt **beide** Instanzen voraus
(Phase 1–10) und richtet alles ein, was keinen laufenden Dienst anfasst:

```bash
sudo /srv/helden/repo/scripts/install.sh
```

Zwei Schritte bleiben von Hand, das Skript nennt sie zum Schluss noch einmal:

```bash
# in /etc/helden-app.env:      HELDEN_DEPLOY_DIR=/srv/helden/deploy
# in /etc/helden-app-dev.env:  HELDEN_DEPLOY_DIR=/srv/helden-dev/deploy
sudo systemctl restart helden-app helden-app-dev
```

Ohne `HELDEN_DEPLOY_DIR` bietet die App die Funktion nicht an. Die Kette prüfen,
Fehlerfälle von Hand auslösen und zurückbauen: `scripts/README.md`.

## Sicherungen und Wiederherstellung

Der Server sichert selbstständig — beim Start und danach alle `BACKUP_INTERVAL_HOURS`
nach `/srv/helden/backups/helden-JJJJ-MM-TT.db`, über die Online-Backup-API von
SQLite (im laufenden Betrieb und WAL-sicher; ein bloßes Kopieren der Datei wäre das
nicht). Pro Tag entsteht genau eine Sicherung, eine vorhandene wird nie
überschrieben.

### Zwei Datenbanken, zwei Takte

Seit dem Wiki gibt es eine **zweite** Datei: `/srv/helden/data/helden-assets.db`
enthält ausschließlich Bilder — Wiki-Bilder und Charakter-Porträts. Sie liegt
bereits innerhalb der `ReadWritePaths` der Unit — an der systemd-Datei ist
**nichts** zu ändern.

Sie hat ihren eigenen Zeitplan: **wöchentlich** nach
`helden-assets-JJJJ-MM-TT.db` (`BACKUP_ASSETS_INTERVAL_HOURS=168`,
`BACKUP_ASSETS_KEEP=8` ≈ zwei Monate). Der Grund ist genau diese Auslagerung:
Bilder sind groß und ändern sich fast nie, täglich mitzukopieren würde jede
Tagessicherung vervielfachen, ohne mehr Inhalt zu schützen.

Zwei Details fallen dabei günstig aus:

- Der Filter `--include 'helden-*.db'` unten **passt bereits** auf
  `helden-assets-JJJJ-MM-TT.db`. Am Auslagerungsskript ist nichts zu ändern,
  die Bilder fahren einfach siebenmal seltener mit.
- Die lokalen Aufräum-Regeln trennen sauber: jede Reihe hat ihr eigenes
  Namensmuster, `BACKUP_KEEP` fasst die Bilder nicht an und umgekehrt.

**Porträts sind mit umgezogen.** Beim ersten Start nach dem Update kopiert der
Server jedes Porträt aus `char_portraits` in die Bilddatenbank und schreibt eine
Zeile ins Journal. **Kopiert, nicht verschoben:** `char_portraits` bleibt
unangetastet stehen und dient weiter als Rückfallebene, falls die Bilddatenbank
fehlt oder ein Rücksprung auf einen älteren Stand nötig wird. Erst wenn eine
Ausgabe ohne Rücksprung vergangen ist, kann die alte Tabelle entfallen — bis
dahin nicht löschen. Der Lauf ist wiederholbar: er füllt nur Lücken.

```bash
journalctl -u helden-app | grep 'Porträt'
```

**Verwaiste Bilder.** Beim Start und danach im selben wöchentlichen Takt räumt der
Server Bilder weg, deren Charakter, Wiki-Seite, Gruppe, Haus, Spieltisch oder Karte
es in `helden.db` nicht mehr gibt. SQLite kann nicht über Dateigrenzen kaskadieren,
deshalb gibt es diesen Durchlauf zusätzlich zu den Lösch-Haken im Code. Weil er sich
dabei ganz auf `helden.db` verlässt, stehen drei Sicherungen davor:

- **Paar-Kennung.** Beide Dateien tragen dieselbe zufällige Kennung (`helden.db` in
  `app_meta`, `helden-assets.db` in ihrer Tabelle `meta`). Passen sie nicht
  zusammen, etwa weil `HELDEN_DB` auf eine leere oder falsche Datei zeigt, räumt der
  Server **nichts** auf. Eine fehlende Kennung wird nur dort von selbst ergänzt, wo
  die Bilddatenbank leer ist; sonst bestätigt die Verwaltung das Paar unter
  **Verwaltung → Wartung → Verwaiste Bilder**.
- **Bremse.** Fehlen auf einmal mehr als ein Viertel aller Bild-Besitzer (und mehr
  als fünf), passiert ebenfalls nichts. Gezählt werden Besitzer, nicht Bilder: Eine
  gelöschte Karte mit Hunderten Kacheln zählt einmal. Ist es gewollt, lässt es sich
  in der Wartung einmalig „trotzdem aufräumen".
- **Quarantäne.** Auch ein regulärer Lauf löscht nicht, sondern verschiebt in die
  Tabelle `assets_quarantaene`. Endgültig gelöscht wird erst nach
  `ASSETS_QUARANTAENE_TAGE` Tagen (Vorgabe 30). Was dort liegt, zeigt die Wartung.

Übersprungene Läufe, Verschiebungen und endgültige Löschungen stehen im Journal:

```bash
journalctl -u helden-app | grep '\[assets\]'
```

**Bilder aus der Quarantäne zurückholen.** Erst prüfen, welcher Besitzer die Id
**jetzt** in `helden.db` trägt: Nach dem Zurückspielen einer älteren Sicherung
vergibt `helden.db` dieselben Ids neu, und die Bilder landeten sonst beim falschen
Charakter. Gibt es den Besitzer gar nicht, verschiebt der nächste Lauf sie einfach
wieder. Bilder, deren Name inzwischen neu vergeben ist, bleiben liegen (das Skript
meldet sie).

```bash
sudo -H -u helden env PATH=/opt/node22/bin:/usr/bin:/bin \
  sh -c "cd /srv/helden/app && npm run bilder:zurueck -- /srv/helden/data/helden-assets.db --liste"
sudo -H -u helden env PATH=/opt/node22/bin:/usr/bin:/bin \
  sh -c "cd /srv/helden/app && npm run bilder:zurueck -- /srv/helden/data/helden-assets.db character 18"
```

**Jede Sicherung wird beim Anlegen geprüft.** Bevor eine neue Datei ihren
endgültigen Namen bekommt, öffnet der Server sie schreibgeschützt und lässt
`PRAGMA integrity_check` laufen. Erst danach werden ältere Sicherungen
aufgeräumt. Fällt die Prüfung durch, wird die Datei als `<name>.db.defekt`
beiseitegelegt, die alten Stände bleiben **alle** stehen, und der nächste Lauf
versucht es erneut. Ohne diese Reihenfolge würde eine still beschädigte Datenbank
die letzten guten Kopien binnen `BACKUP_KEEP` Tagen verdrängen. `.defekt`-Dateien
passen nicht auf das Muster `helden-*.db`: Sie werden weder gezählt noch
aufgeräumt noch nach OneDrive kopiert. Das Ergebnis der letzten Prüfung je Reihe
steht in der App unter **Verwaltung → Wartung → Sicherungen**, Fehlschläge
zusätzlich im Journal:

```bash
journalctl -u helden-app | grep -i 'sicherung'
```

**Probelauf vor dem Wiederherstellen.** `backup:probe` arbeitet auf einer Kopie in
einem frischen Ordner unter `/tmp`, nie auf der angegebenen Datei: Es prüft die
Datei, startet die Datenbank-Seite des Servers darauf (alle Migrationen, Seed,
Nachzieh-Läufe, genau wie ein echter Start) und zeigt die Zeilenzahl jeder
Tabelle vorher und nachher. Damit ist es zugleich ein Test, ob der **aktuelle**
Code mit dieser alten Sicherung zurechtkommt. Die Bilddatenbank ist dabei eine
Wegwerf-Kopie; das Aufräumen verwaister Bilder läuft im Probelauf nicht.

```bash
sudo -H -u helden env PATH=/opt/node22/bin:/usr/bin:/bin \
  sh -c "cd /srv/helden/app && npm run backup:probe -- \
    /srv/helden/backups/helden-2026-08-01.db \
    --bilder /srv/helden/backups/helden-assets-2026-07-27.db"
```

Endet er mit „✓ Die Sicherung lässt sich mit dem aktuellen Stand starten", ist sie
brauchbar (Rückgabewert 0). Zeilen mit „← weniger" sind kein Fehler für sich: Eine
Migration darf Zeilen zusammenlegen (ein alter Reiter wandert in eine Liste). Sie
sind aber das, worauf man schauen sollte. Der Probelauf taugt auch als
regelmäßige Übung: Eine Sicherung ist erst eine Sicherung, wenn sie sich einmal
hat zurückspielen lassen.

**Wiederherstellen.** Immer zuerst den **ganzen** aktuellen Datenordner
beiseitelegen, beide Datenbanken samt ihrer `-wal`-Dateien:

```bash
sudo systemctl stop helden-app
STAMP=$(date +%Y%m%d-%H%M%S)
sudo -u helden tar -czf /srv/helden/backups/vor-restore-$STAMP.tar.gz -C /srv/helden/data .
sudo -u helden cp /srv/helden/backups/helden-2026-08-01.db /srv/helden/data/helden.db
sudo rm -f /srv/helden/data/helden.db-wal /srv/helden/data/helden.db-shm
sudo systemctl start helden-app
```

Das Archiv statt einer Kopie von `helden.db` allein: Der Dienst schreibt beim
Beenden nicht zwingend alles aus der `-wal` in die Hauptdatei, die letzten
Änderungen können also noch dort stehen. `vor-restore-….tar.gz` passt auf keines
der Aufräum-Muster und bleibt liegen, bis es von Hand gelöscht wird. Zurück zum
Stand davor: Dienst stoppen, `/srv/helden/data` leeren, Archiv dorthin auspacken,
Dienst starten.

**Was dabei mit den Bildern passiert.** Nach dem Zurückspielen einer älteren
`helden.db` gehört jedes Bild, das nach dem Sicherungstag angelegt wurde, zu einem
Besitzer, den es dort noch nicht gibt. Trägt die Sicherung schon die Paar-Kennung,
verschiebt der erste Lauf nach dem Start diese Bilder in die Quarantäne; dort sind
sie 30 Tage lang zu retten (siehe oben). Stammt die Sicherung von vor der Kennung,
räumt der Server gar nichts auf, bis die Verwaltung das Paar in der Wartung
bestätigt. Gehört ein Bilderstand zum selben Zeitraum, lässt er sich im selben Zug
zurückspielen: vor dem Start nach `/srv/helden/data/helden-assets.db` kopieren und
`helden-assets.db-wal`/`-shm` löschen, genau wie oben bei `helden.db`. Das Archiv
`vor-restore-….tar.gz` bleibt in jedem Fall der Weg zurück zum Stand davor.

### Auslagerung nach OneDrive (täglich 00:00)

Die lokalen Sicherungen liegen auf derselben Platte wie das Original und schützen
daher nicht gegen deren Ausfall. Ein systemd-Timer kopiert sie deshalb nachts per
rclone weg.

**Wer den Job ausführt, ist eine Sicherheitsentscheidung.** Er läuft als `jonas`,
nicht als `helden`: Der OneDrive-Remote ist nicht auf einen Unterordner beschränkt,
das OAuth-Token gilt also für das **gesamte** Laufwerk. In `/home/jonas` liegt es
außerhalb der Reichweite des Dienstes — dessen Unit setzt `ProtectHome=true`, er
kann `/home` nicht einmal sehen. Läge das Token unter `/srv/helden/`, hätte ein
kompromittierter, aus dem Internet erreichbarer Dienst Vollzugriff auf die Cloud.
Ein `root_folder_id` am Remote hülfe dagegen nicht: Es begrenzt, was rclone
adressiert, nicht den OAuth-Scope.

Damit `jonas` die Sicherungen lesen darf (`/srv/helden` ist `chmod 750`):

```bash
sudo usermod -aG helden jonas      # danach einmal neu anmelden
id                                 # muss "…(helden)" enthalten
```

Das Skript:

```bash
sudo tee /usr/local/bin/helden-backup-onedrive >/dev/null <<'EOF'
#!/bin/bash
# Tägliche Auslagerung der Heldenverwaltungs-Sicherungen nach OneDrive.
set -euo pipefail

QUELLE=/srv/helden/backups
ZIEL="onedrive:Backups/zeitenfall-helden"
CONFIG=/home/jonas/.config/rclone/rclone.conf

echo "→ $QUELLE  →  $ZIEL"

# copy statt sync: lokal räumt der Server nach BACKUP_KEEP Ständen auf, auf
# OneDrive soll die längere Historie erhalten bleiben — sync würde sie mitlöschen.
#
# Der Filter nimmt nur fertige Tagessicherungen mit: Ein abgebrochener Lauf
# hinterlässt "…​.db.part", das nicht auf ".db" endet, ebenso die "-wal"/"-shm".
# Das Muster fasst beide Reihen: helden-JJJJ-MM-TT.db (täglich) und
# helden-assets-JJJJ-MM-TT.db (wöchentlich, die Bilder).
rclone copy "$QUELLE" "$ZIEL" \
    --config "$CONFIG" \
    --include 'helden-*.db' \
    --transfers 2 \
    --retries 3 \
    --log-level INFO

# Ausdünnen: copy räumt nie auf, sonst wächst OneDrive ewig weiter. Ältere
# Tagesstände als 60 Tage fallen weg, der Erste jedes Monats bleibt als
# Langzeit-Historie stehen. Die Wochensicherungen der Bilder sind davon nicht
# betroffen — sie tragen ein anderes Präfix.
rclone delete "$ZIEL" \
    --config "$CONFIG" \
    --include 'helden-????-??-??.db' \
    --exclude 'helden-????-??-01.db' \
    --min-age 60d

ANZAHL=$(rclone lsf "$ZIEL" --config "$CONFIG" | wc -l)
echo "✓ Fertig — $ANZAHL Sicherung(en) liegen auf OneDrive"
EOF

sudo chmod 755 /usr/local/bin/helden-backup-onedrive
/usr/local/bin/helden-backup-onedrive          # einmal von Hand testen
```

> **Stand 2026-12-16 läuft auf dem Server noch eine ältere Fassung** dieses Skripts:
> ohne den Ausdünnungsschritt (`rclone delete …`). Auf OneDrive wird also bisher
> nichts gelöscht. Siehe „Offene Punkte für später".

Service und Timer:

```bash
sudo tee /etc/systemd/system/helden-backup-onedrive.service >/dev/null <<'EOF'
[Unit]
Description=Heldenverwaltung: Sicherungen nach OneDrive auslagern
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=jonas
SupplementaryGroups=helden
ExecStart=/usr/local/bin/helden-backup-onedrive
EOF

sudo tee /etc/systemd/system/helden-backup-onedrive.timer >/dev/null <<'EOF'
[Unit]
Description=Taegliche Auslagerung der Heldenverwaltungs-Sicherungen

[Timer]
OnCalendar=*-*-* 00:00:00 Europe/Berlin
Persistent=true
RandomizedDelaySec=300

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now helden-backup-onedrive.timer
sudo systemctl start helden-backup-onedrive.service    # Testlauf unter systemd
sudo journalctl -u helden-backup-onedrive -n 20 --no-pager
```

Drei Details, die den Unterschied machen:

- **Zeitzone in der Unit statt im System.** Der Server läuft auf `Etc/UTC`; ein
  blankes `00:00:00` fiele auf 2 Uhr deutscher Sommerzeit. Mit dem Suffix
  `Europe/Berlin` stimmt es ganzjährig, die Zeitumstellung inbegriffen. In
  `list-timers` steht `NEXT` dann in UTC — im Sommer also `22:00`, das ist richtig.
- **`Persistent=true`** holt einen verpassten Lauf beim nächsten Start nach. Bei
  einer Maschine, die schon einmal monatelang stand, ist das der halbe Nutzen.
- **Der Testlauf über `systemctl start`** ist nicht dasselbe wie ein Aufruf in der
  eigenen Shell: systemd startet ohne Anmelde-Umgebung, unter `User=` und den
  zugewiesenen Gruppen. Erst wenn er dort läuft, läuft er auch nachts.

> **Auf OneDrive liegt die Sicherung unverschlüsselt** — inklusive der Porträts, die
> als BLOB in der Datenbank stecken. Wer das nicht will, legt einen
> `crypt`-Remote über den OneDrive-Remote und trägt ihn als `ZIEL` ein. Dann gehört
> die Ausgabe von `rclone config show <crypt-remote>` zwingend in einen
> Passwortmanager **außerhalb des Servers**: Der Schlüssel läge sonst auf genau der
> Platte, gegen deren Ausfall die Sicherung schützen soll.

Unabhängig davon nimmt die serverweite Sicherung (Kopia, täglich 06:30)
`/srv/helden/backups` verschlüsselt mit, auf eine zweite Platte und nach OneDrive.
Sie ist außerhalb dieses Repos dokumentiert.

### Nächtlicher Deploy

Einen eigenen Deploy-Timer gibt es nicht. Der Deploy hängt per Drop-in am
Sicherungslauf — erst sichern, dann ausrollen:

```
Sicherung nach OneDrive  →  helden-deploy prod (main)  →  helden-deploy dev (develop)
```

```bash
sudo mkdir -p /etc/systemd/system/helden-backup-onedrive.service.d
sudo tee /etc/systemd/system/helden-backup-onedrive.service.d/override.conf >/dev/null <<'EOF'
[Service]
ExecStartPost=
ExecStartPost=+/usr/bin/flock -n /run/helden-deploy.lock /usr/local/bin/helden-deploy prod
ExecStartPost=+-/usr/bin/flock -n /run/helden-deploy.lock /usr/local/bin/helden-deploy dev
EOF
sudo systemctl daemon-reload
systemctl show helden-backup-onedrive.service -p ExecStartPost | tr ';' '\n' | grep -o 'helden-deploy [a-z]*'
```

Erwartet: `helden-deploy prod`, dann `helden-deploy dev`.

- Die **leere erste Zeile** setzt die Liste zurück. Ohne sie hängen die neuen Zeilen
  an eine ältere an, und deren Befehl liefe weiter mit.
- **`+`** führt den Befehl als root aus statt als `jonas` — nötig, weil
  `helden-deploy` intern `sudo -u` und `systemctl restart` aufruft.
- **`-` nur bei dev:** Ein kaputter `develop`-Stand soll die Sicherung nicht als
  `failed` markieren und den erfolgreichen prod-Deploy überdecken. Der Preis: Ein
  gescheiterter dev-Deploy fällt nur im Journal auf.
- Die Zeilen laufen **nacheinander**, die beiden Client-Builds treffen sich also nie.
  `flock -n` schützt zusätzlich gegen einen gleichzeitig von Hand oder aus der App
  gestarteten Lauf.

**Bekannte Schwäche, bewusst belassen:** Bei `Type=oneshot` läuft `ExecStartPost` nur,
wenn `ExecStart` erfolgreich war. Scheitert der OneDrive-Upload, **entfällt der Deploy
stillschweigend**, für beide Instanzen. Gegenprobe, ab und zu:

```bash
systemctl is-failed helden-backup-onedrive.service      # erwartet: "inactive"
sudo readlink -f /srv/helden/app /srv/helden-dev/app    # bleibt der Zeitstempel stehen, ist die Kette gerissen
journalctl -u helden-backup-onedrive -n 40 --no-pager
```

## Fehlersuche

| Symptom | Ursache und Abhilfe |
|---|---|
| `npm ci` bricht mit `EBADENGINE` ab | Falsches Node im `PATH`. Der Befehl braucht `env PATH=/opt/node22/bin:…` davor. |
| Dienst startet nicht, `journalctl` zeigt `invalid ELF header` | `node_modules` von Windows mitkopiert. Ordner löschen, `npm ci` auf dem Server neu. |
| Anmeldung schlägt fehl, Cookie kommt nicht an | `SECURE_COOKIES=1` bei Zugriff über **`http://`**. Entweder HTTPS nutzen oder die Variable für lokale Tests entfernen. |
| Porträt-Upload endet mit 413 | `client_max_body_size` im Server-Block fehlt. |
| Weltkarten-Upload endet mit 413 oder 504 | Der `location ~ ^/api/weltkarte/…`-Block aus Phase 6d/6e fehlt im Vhost dieser Instanz (413: Größe, 504: Zeitlimit beim Zerlegen in Kacheln). |
| Weltkarten-Upload endet mit 524, oder mit 413 knapp unter 100 MB | Grenze von Cloudflare, nicht von Nginx: höchstens 100 MB je Anfrage und 125 s bis zur Antwort (Phase 6e). Kleineres Bild hochladen. |
| Weiße Seite, API antwortet aber | `client/dist` fehlt — `npm run build` im aktiven Release nachholen. |
| Start endet mit `EACCES` oder `EROFS` | Ein Schreibpfad fehlt in `ReadWritePaths` der Unit (Phase 5). |
| Chat hängt bei „Verbinde …" | Nginx reicht `Upgrade`/`Connection` nicht durch — `helden-proxy-headers.conf` und `helden-websocket-map.conf` aus Phase 6 prüfen. |
| Die falsche Instanz antwortet (dev zeigt Produktionsdaten oder umgekehrt) | `proxy_pass` im Vhost zeigt auf den falschen Port, oder ein Block bindet das alte `snippets/helden-proxy.conf` ein (fest auf 3001). Gleiche Statuscodes beweisen nichts, siehe „Erreichbarkeit prüfen". |
| Von außen nicht erreichbar, Cloudflare-Fehlerseite 1033 oder 502 | Tunnel oder Nginx: `systemctl status cloudflared`, dann der lokale Test mit `Host:`-Kopf aus „Erreichbarkeit prüfen". |
| `/api`-Aufrufe scheitern, im Netzwerk-Tab steht eine Challenge-Seite | Bot Fight Mode in der Cloudflare-Zone ist an (Phase 7a). |
| `429` beim Anmelden | Ratenbegrenzung greift: 5 Versuche pro Minute und IP. Kurz warten. |
| `401` beim Anmelden, obwohl das Konto stimmt | Ein `401` heißt immer „Benutzername oder Passwort falsch". Die Rollenschranke (`RESTRICT_TO_ROLES`) antwortet mit `403`. |
| Neuer Stand kommt nachts nicht an | Die Sicherung ist gescheitert, dann entfällt der Deploy (Abschnitt „Nächtlicher Deploy"). |

Laufende Beobachtung:

```bash
journalctl -u helden-app -f                       # Live-Log
systemctl status helden-app --no-pager            # Zustand, Speicher, Laufzeit
du -h /srv/helden/data/helden.db                  # Größe der Datenbank
```

## Offene Punkte für später

Wo der Server (Stand 2026-12-16) noch vom oben beschriebenen Soll abweicht:

- **Weltkarten-Block fehlt in beiden Vhosts.** Bis er drin ist, enden Kartenbilder
  über 5 MB mit `413` und lange Zerlegungen mit `504`. Nachrüsten wie in Phase 6e
  beschrieben, zuerst für `dev.zeitenfall.de` (dort läuft die Weltkarte), für
  `zeitenfall.de` spätestens mit der Ausgabe, die sie nach `main` bringt.

- **Die Produktion lauscht auf allen Schnittstellen** (`*:3001`): In
  `/etc/helden-app.env` fehlt `HOST=127.0.0.1` (Phase 3). Im Heimnetz ist die App
  damit direkt unter `http://<server>:3001` erreichbar, an Nginx und Ratenlimit
  vorbei. Anmelden lässt sich dort niemand (das `Secure`-Cookie greift über
  `http://` nicht) — sauber ist es trotzdem nicht. Zeile ergänzen,
  `sudo systemctl restart helden-app`, Gegenprobe `ss -ltn | grep 3001` muss
  `127.0.0.1:3001` zeigen. Die dev-Instanz hat die Zeile schon.

- **Das OneDrive-Skript dünnt nicht aus.** Installiert ist eine Fassung ohne den
  `rclone delete`-Schritt; auf OneDrive wächst die Historie also unbegrenzt. Wer das
  will, legt das Skript aus „Auslagerung nach OneDrive" neu an.

- **Spieltisch-Bilder: App 8 MB, Nginx 5 MB.** `POST /api/groups/:id/board/images`
  nimmt bis 8 MB an, der Vhost lässt nur 5 MB durch. Bilder zwischen 5 und 8 MB
  enden mit `413`. Entweder `client_max_body_size` in beiden Vhosts auf `9M` heben
  oder die Grenze in der App senken.

- **Sehr große Weltkarten brauchen womöglich länger als Cloudflare wartet** (125 s).
  Tritt `524` auf, müsste die App sofort antworten und im Hintergrund weiter in
  Kacheln zerlegen; an Nginx oder Cloudflare lässt sich das im Free-Tarif nicht
  lösen.

- **Altlast `snippets/helden-proxy.conf`** liegt noch auf dem Server, ungenutzt
  (Phase 6b). Löschen, damit sie niemand mehr einbindet.
