# Betrieb

Alles für Betreiber: eine Instanz einrichten, sichern und aktualisieren, danach alle Einstellungen und Einzelheiten.

## Von der leeren Maschine zur ersten Einladung

Diese Anleitung richtet eine kleine Instanz für private Feste ein: ein Server, darauf die App, Postgres und Caddy als Proxy für HTTPS. Solange es kein veröffentlichtes Image gibt, baut Docker es auf dem Server aus dem Code.

Alle Befehle laufen als `root` auf dem Server. `sudo -i` öffnet eine solche Shell. Ersetzen musst du nur, was in einem Schritt erwähnt ist.

### 1. Server und Domain

- **Server:** Debian 13 oder Ubuntu 24.04, mindestens 2 GB Arbeitsspeicher (warum, steht unter [Bilder](#bilder)) und 20 GB Speicherplatz. Er steht am besten in der Schweiz oder der EU, denn er speichert Daten von Gästen.
- **Domain:** Eine eigene Subdomain, etwa `fest.example.com`. Beim Anbieter der Domain einen Eintrag `A` mit der IPv4-Adresse des Servers anlegen. Einen Eintrag `AAAA` nur, wenn der Server über IPv6 erreichbar ist.
- **Ports:** Von aussen erreichbar sind nur 22 (SSH), 80 und 443. Viele Anbieter haben dafür eine Firewall in ihrer Verwaltung. Port 80 braucht Caddy für das Zertifikat.
- **Zugang:** Anmeldung über SSH nur mit Schlüssel, nicht mit Passwort. Sicherheitsupdates des Betriebssystems automatisch einspielen lassen.

### 2. Docker installieren

Die Befehle folgen der [Anleitung von Docker](https://docs.docker.com/engine/install/) und gelten für Debian und Ubuntu:

```sh
apt-get update
apt-get install --yes ca-certificates cron curl git openssl rsync
install -m 0755 -d /etc/apt/keyrings
. /etc/os-release
curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install --yes docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

`docker compose version` zeigt danach eine Versionsnummer.

### 3. Code holen und einstellen

```sh
git clone https://github.com/viteinhq/vite.in.git /opt/vitein
cd /opt/vitein
```

In der ersten Zeile des nächsten Blocks die eigene Domain einsetzen und bei `OPERATOR_CONTACT` den eigenen Namen und die eigene Adresse. Der Block erzeugt das Passwort der Datenbank und den Zugangscode selbst. Darum nur einmal ausführen, ein zweites Mal würde er beides ersetzen:

```sh
domain=fest.example.com
install -m 600 /dev/null .env
cat > .env <<EOF
ORIGIN=https://$domain
POSTGRES_PASSWORD=$(openssl rand -hex 32)
CREATE_CODE=$(openssl rand -hex 16)
OPERATOR_CONTACT=Kim Muster <kim@example.com>
EOF
```

- `.env` enthält das Passwort und den Code. Nur `root` darf die Datei lesen, und Git ignoriert sie. Eine Kopie gehört in den Passwortmanager, nicht zu den Backups.
- Das Passwort wird Teil einer Adresse, darum nur Buchstaben und Ziffern verwenden. Postgres übernimmt es beim ersten Start, eine spätere Änderung in `.env` allein genügt nicht.
- Den Code brauchen alle, die Einladungen erstellen dürfen, Gäste nie, siehe [Zugangscode](#zugangscode). `grep CREATE_CODE .env` zeigt ihn an.
- In `.env` lassen sich auch `POWERED_BY`, `RETENTION_DAYS`, `BODY_SIZE_LIMIT` und `PORT` setzen, siehe [Einstellungen](#einstellungen). `PORT` ändert den Port auf dem Rechner, im Container bleibt es 3000. `DATABASE_URL` setzt `compose.yaml` selbst. Docker Compose deutet ein `$` in `.env` als Anfang einer Variable, darum keines verwenden.

### 4. Bauen und starten

```sh
docker compose build
docker compose up --detach --wait
docker compose logs app
```

Der zweite Befehl endet, sobald beide Dienste bereit sind. Im Log steht danach `Listening on`, aber keine Warnung zu `CREATE_CODE` oder `OPERATOR_CONTACT`. Die App ist jetzt nur auf dem Server selbst erreichbar, unter `127.0.0.1:3000`.

**Arbeitsspeicher beim Bauen:** Gemessen auf x64 mit zwei Kernen gelingen die Schritte des Baus mit einer Grenze von 1000 MiB, mit 800 MiB nicht. Docker selbst belegt daneben höchstens 500 MiB, App und Datenbank im Leerlauf rund 100 MiB. Zusammen passt das in 2 GB, aber ohne viel Reserve. Auf einem Server mit genau 2 GB ist es noch nicht gemessen. Darum nicht bauen, während viele Gäste antworten. Bricht der Bau mit `Killed` ab, läuft die bisherige Version weiter.

### 5. HTTPS mit Caddy

Der erste Befehl übernimmt das Beispiel aus dem Abschnitt [Hinter einem Proxy](#hinter-einem-proxy) mit der eigenen Domain. Es hält geheime Links aus den Logs. `$domain` stammt aus Schritt 3. In einer neuen Shell zuerst `cd /opt/vitein` und `domain=…` wiederholen.

```sh
mkdir -p /etc/caddy
sed -n '/^```caddyfile$/,/^```$/p' docs/betrieb.md | sed -e '1d;$d' -e "s/^example\.com {/$domain {/" > /etc/caddy/Caddyfile
docker run --detach --name caddy --restart unless-stopped --network host \
  --log-opt max-size=10m --log-opt max-file=3 \
  --volume /etc/caddy:/etc/caddy:ro --volume caddy-data:/data --volume caddy-config:/config \
  caddy:2-alpine
```

Caddy holt das Zertifikat von selbst und erneuert es. Das klappt erst, wenn der Eintrag der Domain auf den Server zeigt. `docker logs caddy` nennt sonst den Grund. Zertifikate stehen in öffentlichen Verzeichnissen, die Subdomain ist also kein Geheimnis. Nach einer Änderung an `/etc/caddy/Caddyfile` genügt `docker exec caddy caddy reload --config /etc/caddy/Caddyfile`.

Das Beispiel schreibt ein Zugriffslog mit den IP-Adressen der Besucher. Wer es nicht braucht, entfernt den Block `log` innerhalb der Domain, nicht jenen am Anfang der Datei.

### 6. Prüfen

Auch dieser Befehl braucht `$domain` aus Schritt 3:

```sh
curl "https://$domain/healthz"
```

Die Antwort ist `ok`. Danach im Browser:

1. `https://fest.example.com/new` öffnen. Die Seite verlangt den Zugangscode und nennt den Kontakt.
2. Code eingeben, eine Einladung mit erfundenen Angaben erstellen, ein Bild hochladen und veröffentlichen.
3. Den Einladungslink auf dem Handy öffnen, ohne WLAN.
4. Das erste [Backup](#backup) einrichten, bevor echte Gäste antworten.
5. Die Einladung wieder löschen.

### Auf dem eigenen Rechner ausprobieren

Das geht unter Linux ohne Server und ohne Domain. Die Ports 80, 443 und 3000 müssen frei sein, und unter `/etc/caddy` darf noch nichts liegen. Mit Docker Desktop auf macOS oder Windows funktioniert `--network host` nicht ohne Weiteres, das ist nicht getestet. Von den Schritten oben gilt:

- **Schritt 1** entfällt.
- **Schritt 2** entfällt, wenn `docker compose version` schon eine Versionsnummer zeigt. `git`, `curl`, `openssl` und für das tägliche Backup `cron` braucht es trotzdem.
- **Schritt 3** mit `domain=fest.localhost` in der ersten Zeile. Für solche Namen stellt Caddy selbst ein Zertifikat aus und fragt niemanden. In einer neuen Shell vor den Schritten 5 und 6 und vor dem Block hier zuerst `domain=fest.localhost` wiederholen.
- **Schritte 4 und 5** wie oben.
- **Schritt 6** mit diesem Block statt des Befehls `curl` von dort. Programme vertrauen dem Zertifikat nur, wenn man ihnen das Stammzertifikat von Caddy nennt. Es entsteht erst einige Sekunden nach Schritt 5:

```sh
docker cp caddy:/data/caddy/pki/authorities/local/root.crt /tmp/caddy-root.crt
curl --cacert /tmp/caddy-root.crt "https://$domain/healthz"
```

Danach im Browser `https://fest.localhost/new` öffnen und weiter wie in Schritt 6. Der Browser zeigt eine Warnung, bis das Zertifikat dort importiert ist. Ein Handy erreicht diese Adresse nicht. Den Einladungslink darum in einem privaten Fenster öffnen, dort bist du ein fremder Gast.

[Backup](#backup), [Wiederherstellung](#wiederherstellung) und [Update](#update) gehen wie auf einem Server. Der Block unter «Backup» richtet auch hier einen täglichen Lauf ein. Wer den Verlust eines Servers üben will, kopiert vor dem Aufräumen `.env` und mit `cp -a` den Ordner `/var/backups/vitein` an einen anderen Ort und danach zurück, statt mit `rsync`.

**Aufräumen.** Dieser Block löscht alles, was die Anleitung angelegt hat, samt allen Daten, Backups und `.env`:

```sh
docker rm --force caddy
docker volume rm caddy-data caddy-config
cd /opt/vitein &&
docker compose down --volumes --rmi local &&
left=$(docker volume ls --quiet --filter label=com.docker.compose.project=vitein) &&
[ -z "$left" ] &&
cd / &&
rm -rf /opt/vitein /etc/caddy /var/backups/vitein /var/backups/vitein-restoring &&
rm -f /usr/local/sbin/vitein-backup /etc/cron.d/vitein /root/vitein-previous /tmp/caddy-root.crt
```

Benutzt noch ein anderer Container ein Volume, hört der Block vor dem Löschen der Ordner auf. Dann diesen Container entfernen und den Block wiederholen. Die Images von Caddy und Postgres und der Zwischenspeicher vom Bauen bleiben, weil andere Projekte sie benutzen könnten. Ein importiertes Zertifikat auch im Browser wieder entfernen.

## Zugangscode

- **Wozu:** Mit `CREATE_CODE` erstellt nur eine neue Einladung, wer den Code kennt. Gäste brauchen ihn nie. Bearbeiten, Veröffentlichen und Verwalten hängen weiterhin nur am Gastgeberlink. Der Code gibt kein Recht an bestehenden Events.
- **Lang und zufällig:** `openssl rand -hex 16` erzeugt einen guten Code. Einen Satz oder ein bekanntes Wort könnte jemand erraten.
- **Dauer:** Nach der Eingabe merkt sich das Gerät den Zugang 30 Tage.
- **Wechseln:** Den Wert in `.env` ersetzen und `docker compose up --detach --wait` ausführen. Damit endet der Zugang auf allen Geräten.
- **Sperre:** Nach 20 falschen Versuchen in einer Stunde nimmt die App eine Viertelstunde lang keinen Code an, auch nicht den richtigen. Sie zählt alle Absender zusammen, denn hinter einem Proxy kennt sie deren Adresse nicht verlässlich. Ein Fremder kann neue Zugänge so vorübergehend sperren. Wer schon Zugang hat, merkt nichts davon, und Gäste auch nicht.
- **Zählung:** Sie steht nur im Arbeitsspeicher. Ein Neustart setzt sie zurück, und mehrere Container zählen je für sich.
- **Ohne Code:** Die App startet, aber alle, die die Adresse kennen, dürfen Einladungen erstellen. Das Log warnt bei jedem Start mit `CREATE_CODE is not set`.
- **Nicht stattdessen ein Passwort am Proxy:** Damit könnten auch Gäste und die Vorschau in Chats die Einladung nicht öffnen.

## Backup

Ein Backup besteht aus drei Dateien, die zusammengehören: `….dump` mit der Datenbank, `….tar` mit den Bildern und `….sha256` mit den Prüfsummen der beiden. Es entsteht jeden Tag und verschwindet nach 7 Tagen. Gelöschte Gästedaten sind so spätestens eine Woche später auch aus den Backups weg.

**Einrichten:** Diesen Block auf dem Server ausführen.

```sh
cat > /usr/local/sbin/vitein-backup <<'EOF'
#!/bin/sh
# Saves the database first, the pictures right after it, and then the checksums of both files.
set -eu
umask 077
folder=/var/backups/vitein
name=$folder/vitein-$(date +%Y%m%d-%H%M%S)
if [ -e "$folder-restoring" ]; then
  echo "No backup: repeat the restore that has not finished, or delete $folder-restoring" >&2
  exit 1
fi
mkdir -p "$folder"
cd /opt/vitein
# A backup that is not complete never gets its final name.
trap 'rm -f "$name.dump.part" "$name.tar.part" "$name.sha256.part"' EXIT
docker compose --progress quiet exec -T db pg_dump --username=vitein --format=custom vitein > "$name.dump.part"
docker compose --progress quiet cp app:/data/. - > "$name.tar.part"
mv "$name.dump.part" "$name.dump"
mv "$name.tar.part" "$name.tar"
(sha256sum < "$name.dump"; sha256sum < "$name.tar") > "$name.sha256.part"
mv "$name.sha256.part" "$name.sha256"
echo "Backup complete: $name"
EOF
chmod 755 /usr/local/sbin/vitein-backup
cat > /etc/cron.d/vitein <<'EOF'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 5 * * * root vitein-backup 2>&1 | logger -t vitein-backup
0 * * * * root find /var/backups/vitein -type f -mmin +10020 -delete 2>&1 | logger -t vitein-backup
EOF
vitein-backup
```

- Der letzte Befehl erstellt gleich das erste Backup und meldet `Backup complete`. Die App läuft dabei weiter.
- **Zeiten:** Das tägliche Backup entsteht um 05:30 nach der Uhr des Servers, in der Schweiz also nach der Löschung um 03:17 UTC. Jede Stunde löscht die letzte Zeile, was 10'020 Minuten alt ist. Das sind 7 Tage weniger eine Stunde, damit nichts länger als 7 Tage liegt.
- **Kontrolle:** `ls -l /var/backups/vitein` zeigt die Dateien und `journalctl -t vitein-backup` die Meldungen. Regelmässig nachsehen: Scheitert das Backup jeden Tag, ist nach einer Woche keines mehr da.
- **Schutz:** Backups enthalten Namen, Antworten und Angaben zu Allergien im Klartext. Der andere Rechner braucht darum einen verschlüsselten Datenträger. Snapshots des Anbieters enthalten dieselben Daten. Auch sie dürfen höchstens 7 Tage bleiben.
- `.env` ist nicht im Backup, siehe [Schritt 3](#3-code-holen-und-einstellen).

**Kopie ausserhalb des Servers:** Fällt der Server aus, sind auch die Backups darauf weg. Darum holt sie ein anderer Rechner jede Stunde ab. Diesen Block dort ausführen, mit der eigenen Domain. Es braucht `rsync`, `cron` und einen SSH-Schlüssel, der ohne Rückfrage funktioniert:

```sh
mkdir -p -m 700 "$HOME/vitein-backup"
cat > "$HOME/vitein-backup-copy" <<'EOF'
#!/bin/sh
clean() { find "$HOME/vitein-backup" -type f \( -name '.*' -mmin +60 -o -mmin +10020 \) -delete; }
clean
rsync --archive --timeout=300 --rsh='ssh -o ConnectTimeout=30' --exclude='*.part' root@fest.example.com:/var/backups/vitein/ "$HOME/vitein-backup/"
clean
EOF
chmod 700 "$HOME/vitein-backup-copy"
(crontab -l 2>/dev/null | grep -v vitein-backup-copy; echo '10 * * * * "$HOME/vitein-backup-copy"') | crontab -
```

- `rsync` behält Zeit und Rechte der Dateien. Der Rechner löscht darum selbst, was fast 7 Tage alt ist, auch wenn der Server nicht mehr antwortet, und Reste einer abgebrochenen Übertragung nach ein bis zwei Stunden. In diesem Ordner darf nichts anderes liegen. So gilt dieselbe Frist, solange der Rechner läuft. War er aus, löscht er bei der nächsten vollen Stunde und zehn Minuten.
- Ist der Server ausgefallen, bleiben also höchstens 7 Tage für die Wiederherstellung.
- Der Schlüssel öffnet den Server als `root`. Er gehört nur auf diesen Rechner.

## Wiederherstellung

Die Wiederherstellung **ersetzt alles**, was in der Datenbank und unter `/data` steht. `ORIGIN` muss gleich bleiben, sonst funktionieren verschickte Links nicht mehr. Die App muss dieselbe Version haben wie beim Backup oder eine neuere.

**Läuft die Datenbank noch,** zuerst mit `vitein-backup` den jetzigen Stand sichern. War die Wiederherstellung ein Irrtum, führt dieses Backup zurück.

**Auf einem neuen Server** zuerst diese Schritte, sonst gleich weiter mit der Auswahl des Backups:

1. Den Eintrag der Domain auf den neuen Server ändern und die [Schritte 1 und 2](#1-server-und-domain) ausführen. Unter dem alten Namen lehnt SSH den neuen Server zuerst ab. Auf dem eigenen Rechner `ssh-keygen -R fest.example.com` ausführen und beim nächsten Verbinden den Fingerabdruck mit jenem vergleichen, den der Anbieter in seiner Verwaltung oder Konsole zeigt. Das gilt auch für den Rechner mit der Kopie.
2. Aus [Schritt 3](#3-code-holen-und-einstellen) den Code holen. Statt des Blocks mit `openssl` die `.env` aus dem Passwortmanager nach `/opt/vitein/.env` kopieren und mit `chmod 600 /opt/vitein/.env` schützen. Fehlt sie, erzeugt der Block neue Werte. Das geht auch, aber dann gilt ein neuer Zugangscode, und alle Geräte geben ihn neu ein.
3. [Schritt 4](#4-bauen-und-starten) ausführen.
4. Auf dem neuen Server den Ordner anlegen:

   ```sh
   install -d -m 700 /var/backups/vitein
   ```

5. Auf dem Rechner mit der Kopie die Backups hochladen. Zeit und Rechte bleiben erhalten:

   ```sh
   rsync --archive --chown=root:root "$HOME/vitein-backup/" root@fest.example.com:/var/backups/vitein/
   ```

6. Wie unten beschrieben wiederherstellen.
7. Danach `domain=fest.example.com` mit der eigenen Domain setzen, denn der Block aus Schritt 3 fiel weg. Dann [Schritt 5](#5-https-mit-caddy) und [Schritt 6](#6-prüfen) ausführen und das [Backup](#backup) neu einrichten, denn auch der tägliche Lauf fehlt auf dem neuen Server.

**Backup auswählen:** `ls -l /var/backups/vitein` zeigt die Namen mit Datum und Uhrzeit. In dieser Zeile den gewünschten einsetzen, ohne `.dump`, `.tar` und `.sha256`:

```sh
backup=/var/backups/vitein/vitein-20261231-053000
```

Der nächste Block vergleicht zuerst die Prüfsummen und liest das ganze Backup der Datenbank. Scheitert ein Schritt, führt er die folgenden nicht aus. Ist ein Backup beschädigt oder unvollständig, bleiben die jetzigen Daten also stehen:

```sh
cd /opt/vitein &&
(sha256sum < "$backup.dump"; sha256sum < "$backup.tar") | cmp - "$backup.sha256" &&
docker compose run --rm --no-deps -T db pg_restore --file=/dev/null < "$backup.dump" &&
tar -tf "$backup.tar" > /dev/null &&
touch /var/backups/vitein-restoring &&
docker compose down --volumes &&
docker compose up --detach --wait db &&
docker compose exec -T db pg_restore --username=vitein --dbname=vitein --exit-on-error --single-transaction < "$backup.dump" &&
docker compose create app &&
docker compose cp - app:/data < "$backup.tar" &&
rm /var/backups/vitein-restoring &&
docker compose up --detach --wait &&
docker compose cp app:/data/. - | tar -tv --numeric-owner
```

- Die drei Dateien dürfen anderswo liegen oder anders heissen, wenn sie bis auf die Endung gleich heissen.
- Während der Wiederherstellung ist die App nicht erreichbar. Bricht der Block nach dem Löschen der Volumes ab, die Ursache beheben und den ganzen Block mit demselben Backup wiederholen. Bis Datenbank und Bilder wieder da sind, erstellt `vitein-backup` kein Backup. Bricht der Block schon vor dem Löschen der Volumes ab und willst du nicht mehr wiederherstellen, lösche `/var/backups/vitein-restoring`, sonst gibt es keine Backups mehr.
- Backups, die du von Hand an einen anderen Ort kopiert hast, löscht niemand. Entferne sie nach der Wiederherstellung oder der Übung selbst.
- Zum Schluss erscheint die Liste der Bilder. Alle gehören `65532/65532`, dem Benutzer der App.
- Danach eine Einladung mit Bild öffnen.
- Beim Start löscht die App alle Events, deren Frist inzwischen abgelaufen ist. Was Gastgeber oder Gäste nach dem Backup selbst gelöscht haben, ist dagegen wieder da, siehe [Löschung](#löschung). Antworten und Änderungen seit dem Backup fehlen.
- Eine Wiederherstellung einmal üben, bevor es ernst ist, am besten [auf dem eigenen Rechner](#auf-dem-eigenen-rechner-ausprobieren) mit erfundenen Daten.

## Update

Vorher im `CHANGELOG.md` nachlesen, was sich ändert. Steht dort etwas zum Backup, nach dem Update unter [Backup](#backup) den Block «Einrichten» nochmals ausführen, und auf dem Rechner mit der Kopie jenen unter «Kopie ausserhalb des Servers». Das Update ersetzt diese Skripte nicht. Während des Neustarts ist die App einige Sekunden nicht erreichbar.

```sh
cd /opt/vitein &&
vitein-backup &&
git rev-parse HEAD > /root/vitein-previous &&
git switch main &&
git pull --ff-only &&
docker compose build &&
docker compose pull db &&
docker compose up --detach --wait
```

- Die alte Version endet, bevor die neue startet. Die Datenbank passt die neue Version beim Start selbst an.
- `/root/vitein-previous` nennt danach die Version, die vorher lief, auch wenn das nach einer Rückkehr eine ältere war.
- Bricht der Block vor `docker compose up` ab, läuft die alte Version weiter. Nach einem Abbruch ab `git switch` und vor `docker compose up` zuerst `git checkout --detach "$(cat /root/vitein-previous)" && docker compose build` ausführen. Damit gehören Code und Image wieder zur laufenden Version, und der Block lässt sich wiederholen.
- Scheitert `docker compose up`, ist die alte Version schon beendet und die App nicht erreichbar. Den Block dann **nicht wiederholen**, sondern zurück zur vorherigen Version, mit dem Backup, das dieser Block gemeldet hat.
- **Platz schaffen:** `docker image prune --force` löscht alte Images ohne Namen, `docker builder prune --force` den Zwischenspeicher vom Bauen. Beide betreffen den ganzen Rechner. Darum nur auf einem Server ausführen, auf dem sonst nichts mit Docker läuft.

**Zurück zur vorherigen Version:** Die ältere Version kennt den neuen Stand der Datenbank nicht. Darum gehört immer auch ein Backup dazu, und zwar jenes, das der Update-Block mit `Backup complete` gemeldet hat, bevor er die neue Version zum ersten Mal startete. Ein späteres passt nicht zur älteren Version.

```sh
cd /opt/vitein &&
git checkout --detach "$(cat /root/vitein-previous)" &&
docker compose build
```

Danach dieses Backup [wiederherstellen](#wiederherstellung). Damit ist auch diese Anleitung unter `/opt/vitein` die alte. Die aktuelle steht [auf GitHub](https://github.com/viteinhq/vite.in/blob/main/docs/betrieb.md). Das nächste Update geht wie oben, der Block wechselt selbst wieder zu `main`.

**Caddy aktualisieren:** `docker pull caddy:2-alpine`, `docker rm --force caddy` und den Befehl `docker run` aus [Schritt 5](#5-https-mit-caddy) wiederholen. Das Zertifikat bleibt im Volume.

## Image

- `docker build --tag vitein .` baut das Image. Es läuft ohne Root-Rechte (Benutzer 65532) und enthält weder Shell noch Entwicklungswerkzeuge.
- Dauerhafte Dateien liegen nur unter `/data`. Ein dort eingebundener Ordner des Rechners muss dem Benutzer 65532 gehören. Dort liegen die Bilder der Einladungen und jene für Chats, siehe [Bilder](#bilder).
- Sonst schreibt der Container nirgends und läuft darum auch mit `--read-only`.
- Die Schriften liefert die App selbst aus. Ihre Lizenztexte und jene der Bibliotheken für Bilder und QR-Codes liegen unter `/app/licenses`.
- Das Image prüft `/healthz` selbst, `docker ps` zeigt das Ergebnis.
- Ohne Compose `--init` angeben, damit der Container auch während des Starts auf SIGTERM reagiert.

## Einstellungen

Alle Einstellungen kommen beim Start aus Umgebungsvariablen. Fehlt eine Pflichtangabe oder ist ein Wert in dieser Tabelle ungültig, startet die App nicht und nennt Variable, Grund und ein Beispiel. Eine leere Angabe gilt als nicht gesetzt.

| Variable | Pflicht | Standard | Regel |
| --- | --- | --- | --- |
| `ORIGIN` | ja | keiner | Öffentliche Adresse mit `http://` oder `https://`, ohne Pfad, etwa `https://example.com`. Alle Links beginnen damit, und nur Formulare von dieser Adresse werden angenommen |
| `DATABASE_URL` | ja | keiner | Postgres-Verbindung, etwa `postgres://USER:PASSWORD@localhost:5432/vitein` |
| `CREATE_CODE` | nein | keiner | Zugangscode für alle, die Einladungen erstellen, 12 bis 200 Zeichen auf einer Zeile. Leerzeichen am Anfang und Ende zählen nicht. Am besten die Ausgabe von `openssl rand -hex 16`. Fehlt er, dürfen alle Einladungen erstellen, und das Log warnt beim Start, siehe [Zugangscode](#zugangscode) |
| `OPERATOR_CONTACT` | nein | keiner | Wer die Instanz betreibt, mit E-Mail-Adresse oder einer Adresse mit `https://`, etwa `Kim Muster <kim@example.com>`. Steht öffentlich auf der Seite `/privacy` und dort, wo die App den Zugangscode verlangt. Fehlt die Angabe, warnt das Log beim Start |
| `POWERED_BY` | nein | `on` | `off` entfernt den Hinweis «Erstellt mit vite.in» am Ende der Einladungen. Erlaubt sind nur `on` und `off` |
| `PORT` | nein | `3000` | Port, auf dem die App Anfragen annimmt, 1 bis 65535 |
| `RETENTION_DAYS` | nein | `30` | So viele Tage nach dem Event werden die Daten gelöscht, 1 bis 365. Eine Änderung gilt für neue Events und für solche, deren Beginn oder Ende sich danach ändert oder die danach veröffentlicht werden. Absagen und eine Absage zurücknehmen ändern das Datum der Löschung nicht. Andere Angaben ändern es ebenfalls nicht, ausser bei Entwürfen |
| `DATA_DIR` | nein | `/data` | Ordner für die Bilder der Einladungen, als vollständiger Pfad. Er muss bestehen und dem Benutzer der App gehören. Fehlt er, startet die App trotzdem, siehe [Bilder](#bilder) |
| `BODY_SIZE_LIMIT` | nein | `12M` | Grösste erlaubte Anfrage in Bytes, auch mit `K`, `M` oder `G`. Den Standard setzt das Image. Ohne Image gelten 512 KB. Formulare sind unabhängig davon auf 64 KB begrenzt, jene zum Erstellen und Bearbeiten einer Einladung auf 128 KB, jenes zum Einfügen erwarteter Gäste auf 512 KB, aber nur für den Gastgeber des Events. Der höhere Wert gilt nur für das Hochladen von Bildern. Sie dürfen 10 MB haben, bei einem kleineren Wert entsprechend weniger, ohne Image also 448 KB |
| `KEEP_ALIVE_TIMEOUT` | nein | Wert von Node | So viele Sekunden bleibt eine Verbindung ohne Anfrage offen. Ganze Zahl |
| `HEADERS_TIMEOUT` | nein | Wert von Node | So viele Sekunden hat eine Anfrage Zeit, ihre Kopfzeilen zu senden. Ganze Zahl |

`LISTEN_PID` und `LISTEN_FDS` setzt systemd, wenn es den Port für die App öffnet. Von Hand sind sie nicht nötig. `compose.yaml` reicht nur die Variablen weiter, die darin stehen.

Beim Bauen des Images ist keine dieser Angaben nötig. Dasselbe Image läuft auf beliebigen Domains.

## Hinter einem Proxy

`ORIGIN` genügt, und zwar mit der Adresse, die Gäste im Browser sehen. Host-Angaben aus der Anfrage, auch weitergeleitete wie `X-Forwarded-Host`, ignoriert die App. Anfragen, deren Adresse nicht zu `ORIGIN` passt, beantwortet sie mit 400. Der Proxy muss darum den Pfad weiterreichen, nicht die vollständige Adresse.

**Den Proxy keine Seiten komprimieren lassen.** Die App komprimiert ihre Dateien und die Seite der Einladung selbst. Alle anderen Seiten lässt sie absichtlich unkomprimiert, weil sie geheime Links enthalten können.

**Der Proxy muss mit der App HTTP/1.1 sprechen.** Nur so erkennt er, dass eine Gästeliste beim Herunterladen abgebrochen ist, und reicht sie nicht als vollständige Datei weiter. Caddy macht das von sich aus. nginx vor Version 1.29.7 braucht dafür die Zeile `proxy_http_version 1.1;`, siehe die [Dokumentation von nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_http_version).

**Adressen mit geheimen Links gehören nicht ins Log.** Wer eine Adresse unter `/h/`, `/p/` oder `/r/` liest, kann das Event verwalten, für einen Haushalt antworten oder die Antwort ändern. Die App schreibt diese Adressen nie ins Log. Der Proxy davor darf es auch nicht tun, weder im Zugriffslog noch bei Fehlern. Das betrifft die aufgerufene Adresse, das Ziel einer Weiterleitung in der Kopfzeile `Location`, etwa von `http://` auf `https://`, und die vorherige Adresse in der Kopfzeile `Referer`. Ein vollständiges Beispiel für [Caddy](https://caddyserver.com), das sich auch um das Zertifikat für HTTPS kümmert:

```caddyfile
{
	# Fehler, etwa wenn die App nicht antwortet.
	log {
		format filter {
			request>uri regexp "(?i)([/\\]|%(25)*(2f|5c))(h|p|r|%(25)*([46]8|[57][02]))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
			request>headers>Referer delete
			resp_headers>Location regexp "(?i)([/\\]|%(25)*(2f|5c))(h|p|r|%(25)*([46]8|[57][02]))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
		}
	}
}

example.com {
	# Zugriffslog. Ohne diesen Block schreibt Caddy keines.
	log {
		format filter {
			request>uri regexp "(?i)([/\\]|%(25)*(2f|5c))(h|p|r|%(25)*([46]8|[57][02]))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
			request>headers>Referer delete
			resp_headers>Location regexp "(?i)([/\\]|%(25)*(2f|5c))(h|p|r|%(25)*([46]8|[57][02]))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
		}
	}
	reverse_proxy 127.0.0.1:3000
}
```

Caddy bricht eine Antwort von sich aus ab, wenn eine Minute lang nichts weitergeht ([`write_idle`](https://caddyserver.com/docs/caddyfile/options)). Mit diesem Beispiel kam eine Gästeliste mit rund 10 MB über Leitungen mit 90 bis 1000 kbit/s ganz an. Liest dagegen ein Empfänger über HTTP/2 selbst nur langsam, kann der Download nach einer Minute enden, und zwar als gescheitert und nicht als vollständig. Das hängt davon ab, wie viel er auf einmal annimmt (Fenster). Node mit einem Fenster von 4 MB verlor die Verbindung nach 61 Sekunden, curl und Node mit dem üblichen Fenster luden nach 150 bis 200 Sekunden noch.

Statt des geheimen Teils steht damit nur ein Strich im Log, etwa `/h/-`, `/p/-` oder `/r/-`. Ein kodierter Buchstabe bleibt kodiert, aus `/%68/…` wird also `/%68/-`. Die Regel erkennt auch Grossbuchstaben (`/H/`), doppelte Schrägstriche, den umgekehrten Schrägstrich und Links in einer Abfrage (`?next=/h/…`). Vor und nach dem Buchstaben muss ein Trennzeichen stehen. Buchstabe und Trennzeichen dürfen mit Prozentzeichen kodiert sein (`/%68/`, `%2Fh%2F`). Mehrfach kodiert erkennt sie die Regel nur, wenn jedes Mal bloss das Prozentzeichen selbst neu kodiert wurde (`/%2568/`). Andere Kodierungen, etwa Base64, erkennt sie nicht. Bei einem anderen Proxy dieselben Pfade ausnehmen und danach prüfen: `/h/test` aufrufen, über `http://` und `https://`, mit laufender und mit gestoppter App, und in allen Logs nach `/h/test` suchen.

**Bilder brauchen Platz.** Für die Seite `/e/…/host/image` muss der Proxy mindestens 11 MB durchlassen: höchstens 10 MB für das Bild und 64 KB für den Rest des Formulars. nginx erlaubt von sich aus nur 1 MB und braucht darum im Block `server` diese Zeile:

```nginx
client_max_body_size 11m;
```

Das Beispiel für Caddy oben setzt keine Grenze. Die übrigen Seiten begrenzt die App selbst. Weist der Proxy ein Bild trotzdem ab, zeigt die Seite mit JavaScript eine Meldung, und alle Eingaben bleiben. Ohne JavaScript erscheint die Fehlerseite des Proxys.

Kopfzeilen für den Schutz der Seiten, etwa `Referrer-Policy` und `Content-Security-Policy`, setzt die App selbst. Der Proxy darf sie nicht überschreiben. Mit `Referrer-Policy: no-referrer` würden Browser keine Formulare mehr absenden können.

Ohne HTTPS ist jeder geheime Link im Netz lesbar. `http://` darum nur zum Testen verwenden.

## Überwachung

`GET /healthz` antwortet mit 200, wenn die Datenbank erreichbar ist, sonst mit 503. Ist Postgres kurz weg, läuft die App weiter und verbindet sich von selbst neu.

Nach einem unerwarteten Fehler ausserhalb einer Anfrage beendet sich die App mit Exit-Code 1. Das Log nennt Art, Fehlercode und Stelle im Code, aber keine Meldung. `compose.yaml` startet die App danach neu. Ohne Compose `--restart unless-stopped` angeben.

## Beenden

Bei SIGTERM nimmt die App keine neuen Anfragen an, beantwortet die laufenden innert höchstens 30 Sekunden und schliesst dann die Verbindungen zur Datenbank. Dafür und für einen laufenden Löschlauf bleiben zwei Sekunden, auch wenn Postgres nicht mehr antwortet. Den Löschlauf setzt der nächste Start fort. Docker bricht von sich aus schon nach 10 Sekunden ab, darum ohne Compose `docker stop --timeout 35` verwenden. `compose.yaml` wartet lange genug.

## Löschung

- **Wann:** Die App löscht Events, deren Frist abgelaufen ist, bei jedem Start und täglich um 03:17 UTC, zusammen mit Fragen, Antworten, Links und Bildern. War sie um diese Zeit aus, holt sie den Lauf nach dem Start nach. Das Datum der Löschung steht auf der Einladung. Ab dann ist das Event nicht mehr erreichbar, gelöscht wird es beim nächsten Lauf. Der Gastgeber kann sein Event auch sofort löschen.
- **Log:** Es nennt nur die Anzahl, etwa `Expired events deleted: 3`. Mit `Expired events that could not be deleted: 1` oder `The expired events could not be read` ist etwas gescheitert, der Code in Klammern stammt von Postgres. Lassen sich einzelne Events nicht löschen, löscht der Lauf die übrigen trotzdem. Was übrig bleibt, versucht der nächste Lauf erneut. Steht dieselbe Zeile jeden Tag im Log, die Ursache in der Datenbank suchen.
- **Uhr:** Es zählt die Uhr von Postgres. Weicht jene der App um mehr als fünf Minuten ab, löscht der Lauf nichts und schreibt einen Fehler ins Log. Dann die Uhren beider Rechner stellen, etwa mit NTP, und die App neu starten. Laufen App und Postgres auf demselben Rechner, haben sie dieselbe Uhr. Geht sie falsch, bemerkt die App das nicht.
- **Backups** enthalten gelöschte Daten und Bilder, bis sie selbst ablaufen. Sie darum nur so lange aufbewahren wie nötig. Nach einer Wiederherstellung löscht der nächste Start alle Events, deren Frist inzwischen abgelaufen ist. Events, die ein Gastgeber vor der Frist gelöscht hat, sind dagegen wieder da, bis ihre Frist abläuft, ebenso Antworten, die ein Gast gelöscht hat.
- **Heruntergeladene Listen** mit Antworten oder erwarteten Gästen liegen ausserhalb von vite.in. Die App löscht sie nicht, auch nicht nach Ablauf der Frist. Gastgeber sehen diesen Hinweis neben dem Knopf.
- **Aufgaben** plant [pg-boss](https://github.com/timgit/pg-boss) in derselben Datenbank, im Schema `pgboss`. Seine Tabellen enthalten keine Angaben zu Events oder Gästen. Kann pg-boss nicht starten, läuft die App trotzdem, schreibt `A background job failed` ins Log und versucht es spätestens jede Minute erneut. Bis dahin löscht nur der Start. Dieselbe Zeile wiederholt sich auch, wenn die Datenbank im Betrieb ausfällt, mehrmals pro Minute, bis sie wieder da ist. Danach arbeitet pg-boss von selbst weiter.

## Bilder

- **Ordner:** Die Bilder der Einladungen liegen in `DATA_DIR`, im Image also unter `/data`. `compose.yaml` legt dafür das Volume `files` an. Ein eigener Ordner des Rechners muss dem Benutzer 65532 gehören, etwa mit `sudo chown 65532:65532 ORDNER` und `sudo chmod 700 ORDNER`. Die Dateien gibt nur die App heraus, der Proxy braucht keinen Zugriff auf den Ordner. Er enthält Bilder von Gästen und Gastgebern und gehört darum nie in einen öffentlichen Ordner eines Webservers.
- **Platz:** Pro Event höchstens ein Bild in zwei Grössen, zusammen meist unter 1 MB. Das Original speichert die App nicht. Dazu kommt pro veröffentlichtem Event ein Bild für Chats mit höchstens 300 KB.
- **Speicher:** Zwei Bilder verarbeitet die App gleichzeitig, jedes in einem eigenen Prozess. Ein gewöhnliches Foto braucht dafür rund 100 bis 160 MB, die anspruchsvollsten Bilder innerhalb der Grenzen von 50 Millionen Bildpunkten, 30'000 pro Seite, 200 Millionen Byte ohne Kompression und 4 MB für das Farbprofil gemessen bis rund 640 MiB auf arm64 und rund 670 MiB auf x64 (emuliert). Dazu kommen bis zu vier Uploads, die gleichzeitig im Speicher der App liegen. Unter dieser Last wächst sie bis auf rund 500 MiB. Für eine öffentliche Instanz darum 2 GB Arbeitsspeicher einplanen: Gemessen mit je 20 gleichzeitigen Uploads der anspruchsvollsten Bilder belegt der Container zusammen höchstens 1554 MiB, und 1692 MiB, wenn daneben 32 Downloads der grössten Gästeliste laufen. Diese Werte sind nur auf arm64 gemessen. Mit 1 GB gelingen gewöhnliche Fotos auch unter dieser Last, die anspruchsvollsten Bilder dagegen kaum. Wird der Speicher knapp, beendet Linux zuerst den Prozess für das Bild. Dann scheitert nur dieses Hochladen, und das Log nennt `A picture could not be processed (signal SIGKILL)`. Reicht der Speicher auch für die App selbst nicht, endet sie, und `compose.yaml` startet sie neu.
- **Bilder für Chats:** Beim Veröffentlichen und nach jeder sichtbaren Änderung zeichnet die App ein Bild mit Titel und Datum, das Chats neben dem Einladungslink zeigen, nie beim Abruf. Das geschieht in einem eigenen Prozess auf denselben zwei Plätzen wie das Hochladen, darum bleibt es beim Arbeitsspeicher von oben. Gemessen braucht der Prozess rund 120 bis 150 MiB auf arm64 und rund 150 bis 195 MiB auf x64 (emuliert). Mit 20 gleichzeitigen Uploads anspruchsvoller Bilder und 20 gleichzeitigen Veröffentlichungen belegte der Container höchstens 1109 MiB (arm64). Der Gastgeber wartet höchstens fünf Sekunden darauf. Dauert es länger, entsteht das Bild im Hintergrund. Gelingt es nicht, zeigen Chats ein fertiges Bild der Vorlage ohne Text, und das Log nennt einmal `A picture for chats could not be made` mit dem Grund, ohne Event und Titel. Endet die App, während sie zeichnet, lautet der Grund `the app stopped`. Endet sie hart, etwa bei einem Stromausfall oder mit SIGKILL, kann sie nichts mehr ins Log schreiben. In allen Fällen holt das nächste Speichern der Einladung oder ihres Bilds das Fehlende nach, auch wenn sich nichts Sichtbares ändert, solange das Event nicht begonnen hat. Enthält ein Titel Buchstaben, die der Schrift fehlen, etwa kyrillische, gilt ebenfalls das fertige Bild, und im Log steht nichts. Auch Events, die vor dieser Version veröffentlicht wurden, haben es, bis der Gastgeber sie wieder speichert.
- **Damit Chats das Bild finden,** muss der Einladungslink unter `ORIGIN` öffentlich erreichbar sein, auch ohne Cookie und ohne Anmeldung am Proxy. In einem privaten Netz oder hinter einem Passwort zeigen Chats nur den Link.
- **Ordner nicht benutzbar:** Fehlt er oder darf die App nicht hineinschreiben, läuft alles ausser dem Hochladen und den Bildern für Chats. Der Gastgeber sieht eine Meldung, und das Log nennt einmal `Pictures cannot be stored` mit dem Code des Systems: `ENOENT` für einen fehlenden Ordner, `EACCES` oder `EROFS` für fehlende Rechte, `ENOSPC` für einen vollen Datenträger. `/healthz` bleibt bei 200. Nach der Korrektur ist kein Neustart nötig.
- **Löschung:** Wird ein Bild ersetzt oder entfernt oder ein Event gelöscht, löscht die App die Dateien gleich danach. Scheitert das, versucht sie es beim nächsten Lauf wieder, spätestens am nächsten Tag und bei jedem Start. Das Log nennt die Anzahl, etwa `Files deleted: 2` oder `Files that could not be deleted: 2`. Endet die App mitten im Hochladen, löscht der erste Lauf, der mindestens eine Stunde später stattfindet, die übrig gebliebenen Dateien.
- **Einbinden vor dem Start:** Ist der richtige Datenträger nicht eingebunden und der Ordner darum leer, hält die App Dateien für schon gelöscht, die auf ihm noch liegen. Sie räumt sie später nicht mehr weg.
- **Backup:** Datenbank **und** `DATA_DIR` immer zusammen sichern und zusammen wiederherstellen, am einfachsten bei gestoppter App. Im Betrieb zuerst die Datenbank sichern, gleich danach den Ordner. Fehlt nach der Wiederherstellung eine Datei, zeigt die Einladung an ihrer Stelle die Bildbeschreibung. Fehlt das Bild für Chats, zeigen sie bis zur nächsten sichtbaren Änderung keines.
- **Grenze der Löschung:** Die App durchsucht den Ordner nie und löscht nur, was in der Datenbank steht. So löscht eine versehentlich falsche Datenbank keine fremden Bilder. Stammen Datenbank und Dateien aus verschiedenen Zeitpunkten, bleiben darum Bilder ohne Eintrag für immer liegen. Sie sind nicht abrufbar, müssen aber von Hand gelöscht werden. Ob eine Datei noch gebraucht wird, zeigt `SELECT storage_key FROM asset`: Ihr Name beginnt mit diesem Wert.

## Datenbank

- **Rechte:** Der Benutzer in `DATABASE_URL` braucht das Recht `CREATE` auf der Datenbank und im Schema `public`. Damit legt die App ihre Tabellen an und dazu die Schemas `drizzle` und `pgboss`. Dem Besitzer der Datenbank fehlt nichts. Die App benutzt zusätzlich zu den Verbindungen für Anfragen höchstens zwei für Aufgaben, sie heissen in `pg_stat_activity` `vitein-jobs`.

- **Postgres:** Unterstützt sind die Hauptversionen, die das Postgres-Projekt noch pflegt. Getestet wird mit der ältesten und der neuesten, derzeit 15 und 19.
- **Migrationen** laufen bei jedem Start automatisch. Starten mehrere Container gleichzeitig, migriert einer, die anderen warten.
- **Scheitert eine Migration,** startet die App nicht. Alle Migrationen eines Starts laufen in einer Transaktion, die Datenbank bleibt also auf dem alten Stand. Nur wenn die Verbindung genau beim Abschluss abbricht, kann die Migration schon vollständig übernommen sein. Der nächste Start erkennt das. Das Log nennt den Fehlercode, wenn vorhanden mit Tabelle und Regel, oder dass die Verbindung abbrach. Beendet die Gegenseite schon den Aufbau der Verbindung oder antwortet sie nicht, steht dort `no connection to the database`. Gibt es sonst keinen Code, steht dort `unknown error`. Mehr nennt es nicht, denn die vollständige Meldung kann Gästedaten enthalten.
- Die App liest die Migrationen aus dem Ordner `drizzle/` und muss aus dem Ordner gestartet werden, der ihn enthält.
- **Log von Postgres:** Verletzt eine Eingabe eine Regel der Datenbank, schreibt Postgres von sich aus die ganze Zeile ins eigene Log, also auch Name und Notiz eines Gastes. `compose.yaml` schaltet das mit `log_error_verbosity=terse` ab. Wer eine eigene Datenbank benutzt, setzt dieselbe Einstellung, etwa mit `ALTER SYSTEM SET log_error_verbosity = 'terse'` und danach `SELECT pg_reload_conf()`. Sie wirkt nur beim gewöhnlichen Textformat. Mit `csvlog` oder `jsonlog` in `log_destination` schreibt Postgres die Zeile trotzdem.
- **Zeitlimits:** Jede Abfrage wartet höchstens 0,5 Sekunden auf eine Sperre und dauert höchstens 2,5 Sekunden. Speichert jemand anderes gerade am selben Event, versucht die App es nach einer abgelaufenen Sperre bis zu zweimal nochmals, zusammen höchstens rund 2 Sekunden lang. Unter hoher Last kommt das Warten auf eine freie Verbindung dazu, dann kann es länger dauern. Reicht das nicht, antwortet sie mit Status 503 und der Meldung, dass nichts gespeichert ist, und das Log nennt den Code 55P03. Steht er häufig im Log, ist der Server überlastet, oder ein anderes Programm hält Sperren. Löscht der Gastgeber sein Event oder ein Gast seine eigene Antwort, wiederholt die App nichts und antwortet gleich mit 503. Dauert eine Abfrage zu lange, erhält der Gast eine Fehlerseite mit Status 500, und das Log nennt den Code 57014. Eine Ausnahme sind Änderungen am Bild: Ist das Event zu lange gesperrt, bittet eine Meldung mit Status 503 den Gastgeber um einen neuen Versuch, und im Log steht nichts. Antwortet Postgres oder das Netz gar nicht, gibt die App jede Abfrage nach 2,75 Sekunden auf und schliesst die Verbindung. Das Log nennt dann keinen Code. Die Grenzen gelten pro Abfrage: Ist die Datenbank stumm, kann eine Anfrage mehrmals nacheinander warten. Sobald Postgres wieder antwortet, verbindet sich die App von selbst neu. Hält ein anderes Programm ein einzelnes Event gesperrt, bleiben die übrigen erreichbar. Für Migrationen gelten diese Grenzen nicht, für die Löschung und andere Aufgaben höhere: 5 Sekunden für eine Sperre und 60 pro Abfrage.
- **PgBouncer:** Die App braucht eine direkte Verbindung zu Postgres. Beim Verbinden setzt sie `lock_timeout` und `statement_timeout`, und PgBouncer weist das von sich aus mit dem Code 08P01 ab. Mit `ignore_startup_parameters = lock_timeout,statement_timeout` nimmt er die Verbindung an, aber beide Zeitlimits fallen weg. Dann gibt nur noch die App nach 2,75 Sekunden auf, während die Abfrage in Postgres weiterlaufen und Sperren halten kann. Getestet ist die App nur mit direkter Verbindung.
- **Vor jedem Update** ein Backup der Datenbank und der [Bilder](#bilder) anlegen.
- **Beim Update** die alte Version beenden, bevor die neue startet, und nicht zwei Versionen nebeneinander betreiben. Eine Version ohne Bilder für Chats lässt nach einer Änderung das bisherige Bild stehen. Das gilt auch nach der Rückkehr zu ihr. Erst die nächste sichtbare Änderung mit der neuen Version ersetzt es. Eine Version ohne Bestätigungen hält auch nicht fest, dass sich der Beginn geändert hat: Der Hinweis «Geändert» auf der Einladung wird dann nicht erneuert, und frühere Antworten gelten weiter als bestätigt. Eine Version ohne Kalendereintrag zählt ihre Änderungen nicht mit. Lädt ein Gast die Datei danach neu, hält sein Kalender sie allenfalls nicht für neuer. Die nächste wichtige Änderung mit der neuen Version zählt wieder.
