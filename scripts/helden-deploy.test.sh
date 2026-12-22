#!/bin/bash
# Runs helden-deploy against a pretend server in a temporary directory: fake
# systemctl, curl, sudo, npm and git, real files and symlinks. Runs on GitHub with
# every push (.github/workflows/test.yml) or by hand: bash scripts/helden-deploy.test.sh
#
# The fake service depends on the kind of release: `kaputt` crashes before it
# answers, `stumm` runs but never answers, `schleife` answers with a new boot id
# every time (a crash loop), `ohne-client` serves the API but not the page.
set -uo pipefail
HIER="$(cd "$(dirname "$0")" && pwd)"

# Without an argument: all parts at once, each with its own pretend server.
if [ $# = 0 ]; then
  AUS=$(mktemp -d); trap 'rm -rf "$AUS"' EXIT; PIDS=''; RC=0
  for teil in update absturz still aufraeumen; do bash "$0" "$teil" > "$AUS/$teil" 2>&1 & PIDS="$PIDS $!"; done
  for pid in $PIDS; do wait "$pid" || RC=1; done
  cat "$AUS"/*
  exit "$RC"
fi
TEIL="$1"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export T
BASE="$T/srv/helden"
mkdir -p "$T/bin" "$T/etc" "$BASE/repo" "$BASE/data" "$BASE/backups" "$BASE/deploy" "$BASE/releases"
printf 'PORT=4711\nHELDEN_DB=%s\nBACKUP_DIR=%s\n' "$BASE/data/helden.db" "$BASE/backups" > "$T/etc/helden-app.env"
sed -e "s#/srv/#$T/srv/#g" -e "s#/etc/#$T/etc/#g" -e "s/seq 1 60/seq 1 8/" "$HIER/helden-deploy" > "$T/helden-deploy"

stub() { { echo '#!/bin/bash'; cat; } > "$T/bin/$1"; chmod +x "$T/bin/$1"; }
stub id <<<'echo 0'
stub sleep <<<'exit 0'
stub journalctl <<<'echo "(Journal)"'
# sudo -H -u <user> env PATH=... sh -c "<cmd>"  ->  sh -c "<cmd>", keeping the stubs on PATH
stub sudo <<<'shift 5; exec "$@"'
stub npm <<<'exit 0'
stub node <<<'[ ! -f "$T/sicherung-kaputt" ] || exit 1; cat > /dev/null; cp "$2" "$3"'
stub git <<'S'
case "$*" in
  *rev-parse*) cat "$T/sha" ;;
  *archive*) d=$(mktemp -d); cp "$T/art" "$d/art"; tar -c -C "$d" .; rm -rf "$d" ;;
esac
S
stub systemctl <<'S'
echo "$*" >> "$T/systemctl.log"
case "$1" in
  show) cat "$T/neustarts" 2>/dev/null || echo 0 ;;
  restart) echo 0 > "$T/neustarts"; echo "boot-$RANDOM$RANDOM" > "$T/boot" ;;
esac
exit 0
S
stub curl <<'S'
art=$(cat "$T/srv/helden/app/art")
absturz() { echo $(($(cat "$T/neustarts") + 1)) > "$T/neustarts"; echo "boot-$RANDOM$RANDOM" > "$T/boot"; }
[ "$art" != stumm ] || exit 7
[ "$art" != kaputt ] || { absturz; exit 7; }
case "$*" in
  *4711/api/health*)
    [ "$art" != schleife ] || absturz
    echo "{\"ok\":true,\"boot\":\"$(cat "$T/boot")\",\"wartung\":false}" ;;
  *4711/) [ "$art" != ohne-client ] || exit 22; echo '<div id="root"></div>' ;;
  *) exit 7 ;;
esac
S

FEHLER=0
pruefe() { if eval "$2"; then echo "  ok   $1"; else echo "  FEHL $1"; FEHLER=$((FEHLER + 1)); fi; }
# lauf <sha> <kind of release> [VAR=value ...]
lauf() {
  echo "$1" > "$T/sha"; echo "$2" > "$T/art"; : > "$T/systemctl.log"; shift 2
  env "$@" PATH="$T/bin:$PATH" bash "$T/helden-deploy" prod > "$T/aus" 2>&1; RC=$?
}
aktiv() { local a; a=$(readlink -f "$BASE/app"); echo "${a##*-}"; }
status() { cat "$BASE/deploy/status.json" 2>/dev/null; }
neugestartet() { grep -q '^restart' "$T/systemctl.log"; }

grundstand() { echo daten > "$BASE/data/helden.db"; lauf aaa2 gut; }
schlaegt_fehl() {
  local alt; alt=$(aktiv); echo "Neue Version: $1"; lauf "neu$1" "$1"
  pruefe "meldet den Fehler" '[ $RC = 1 ]'
  pruefe "voriger Stand läuft wieder" "[ \"\$(aktiv)\" = $alt ]"
  pruefe "letzte Zeile erklärt es" 'tail -n 1 "$T/aus" | grep -q "läuft wieder.*vor-deploy-"'
  pruefe "in der App sichtbar" 'status | grep -q fehlgeschlagen && grep -q "läuft wieder" "$BASE/deploy/fehler.txt"'
}

case "$TEIL" in
update)
  echo "Erste Installation"; lauf aaa1 gut
  pruefe "läuft" '[ $RC = 0 ] && [ "$(aktiv)" = aaa1 ]'
  pruefe "ohne Datenbank keine Sicherung" '! ls "$BASE"/backups/vor-deploy-* >/dev/null 2>&1'
  echo "Normales Update"; grundstand
  pruefe "läuft" '[ $RC = 0 ] && [ "$(aktiv)" = aaa2 ]'
  pruefe "Datenbank vorher gesichert" 'cmp -s "$BASE"/backups/vor-deploy-*-aaa2.db "$BASE/data/helden.db"'
  pruefe "Ergebnis notiert" 'status | grep -q fertig'
  echo "Unverändert"; lauf aaa2 gut
  pruefe "fasst den Dienst nicht an" '[ $RC = 0 ] && ! neugestartet'
  echo "Sicherung scheitert"; touch "$T/sicherung-kaputt"; lauf aaa3 gut
  pruefe "bricht vor dem Umschalten ab" '[ $RC != 0 ] && ! neugestartet && [ "$(aktiv)" = aaa2 ]'
  ;;
absturz)
  grundstand
  schlaegt_fehl kaputt
  echo "Dieselbe defekte Version, nächste Nacht"; lauf neukaputt kaputt
  pruefe "wird übersprungen" '[ $RC = 0 ] && ! neugestartet && [ "$(aktiv)" = aaa2 ]'
  lauf neukaputt gut HELDEN_DEPLOY_STATUS="$T/anzeige"
  pruefe "aus der App heraus erneut versucht" '[ $RC = 0 ] && [ "$(aktiv)" = neukaputt ] && grep -q fertig "$T/anzeige"'
  pruefe "Merker gelöscht" '[ ! -e "$BASE/deploy-gescheitert" ]'
  echo "Beide Stände defekt"; echo kaputt > "$(readlink -f "$BASE/app")/art"; lauf defekt2 kaputt
  pruefe "sagt, dass Handarbeit nötig ist" '[ $RC = 1 ] && tail -n 1 "$T/aus" | grep -q "auch der vorige Stand"'
  ;;
still)
  grundstand
  for art in schleife stumm ohne-client; do schlaegt_fehl "$art"; done
  ;;
aufraeumen)
  grundstand
  echo "Aufräumen"; for i in 1 2 3 4 5 6; do lauf "ver$i" gut; done
  pruefe "fünf Sicherungen bleiben" '[ "$(ls "$BASE"/backups/vor-deploy-*.db | wc -l)" = 5 ]'
  pruefe "drei Stände bleiben, auch der aktive" '[ "$(ls "$BASE/releases" | wc -l)" = 3 ] && [ "$(aktiv)" = ver6 ]'
  ;;
*) echo "unbekannter Teil: $TEIL" >&2; exit 2 ;;
esac

[ "$FEHLER" = 0 ] || { echo "$FEHLER Fehler. Letzte Ausgabe:"; cat "$T/aus"; exit 1; }
