# Betrieb

Alles für Betreiber: Start, Einstellungen, Betrieb.

## Start mit Docker Compose

`compose.yaml` startet die App und Postgres. Solange es kein veröffentlichtes Image gibt, baut Docker es beim ersten Start aus diesem Ordner.

1. Im Ordner von `compose.yaml` eine Datei `.env` anlegen:

   ```sh
   ORIGIN=https://example.com
   POSTGRES_PASSWORD=
   ```

2. Als `POSTGRES_PASSWORD` die Ausgabe von `openssl rand -hex 32` eintragen. Es gibt keinen Standardwert. Das Passwort wird Teil einer Adresse, darum nur Buchstaben und Ziffern verwenden. Postgres übernimmt es beim ersten Start, eine spätere Änderung in `.env` allein genügt nicht.
3. `docker compose up --detach --wait` ausführen. Der Befehl endet, sobald beide Dienste bereit sind.

Die App ist danach nur auf demselben Rechner erreichbar, unter `127.0.0.1:3000`. Ein Proxy davor übernimmt HTTPS. In `.env` ändert `PORT` den Port auf dem Rechner, im Container bleibt es 3000. `RETENTION_DAYS` und `BODY_SIZE_LIMIT` lassen sich dort ebenfalls setzen, `DATABASE_URL` setzt `compose.yaml` selbst.

## Image

- `docker build --tag vitein .` baut das Image. Es läuft ohne Root-Rechte (Benutzer 65532) und enthält weder Shell noch Entwicklungswerkzeuge.
- Dauerhafte Dateien liegen nur unter `/data`. Ein dort eingebundener Ordner des Rechners muss dem Benutzer 65532 gehören. Derzeit speichert die App noch keine Dateien.
- Sonst schreibt der Container nirgends und läuft darum auch mit `--read-only`.
- Die Schriften liefert die App selbst aus. Ihre Lizenztexte liegen unter `/app/licenses`.
- Das Image prüft `/healthz` selbst, `docker ps` zeigt das Ergebnis.
- Ohne Compose `--init` angeben, damit der Container auch während des Starts auf SIGTERM reagiert.

## Einstellungen

Alle Einstellungen kommen beim Start aus Umgebungsvariablen. Fehlt eine Pflichtangabe oder ist ein Wert in dieser Tabelle ungültig, startet die App nicht und nennt Variable, Grund und ein Beispiel.

| Variable | Pflicht | Standard | Regel |
| --- | --- | --- | --- |
| `ORIGIN` | ja | keiner | Öffentliche Adresse mit `http://` oder `https://`, ohne Pfad, etwa `https://example.com`. Alle Links beginnen damit, und nur Formulare von dieser Adresse werden angenommen |
| `DATABASE_URL` | ja | keiner | Postgres-Verbindung, etwa `postgres://USER:PASSWORD@localhost:5432/vitein` |
| `PORT` | nein | `3000` | Port, auf dem die App Anfragen annimmt, 1 bis 65535 |
| `RETENTION_DAYS` | nein | `30` | So viele Tage nach dem Event werden die Daten gelöscht, 1 bis 365. Eine Änderung gilt für neue Events und für solche, deren Datum oder Status sich danach ändert |
| `BODY_SIZE_LIMIT` | nein | `12M` | Grösste erlaubte Anfrage in Bytes, auch mit `K`, `M` oder `G`. Den Standard setzt das Image. Ohne Image gelten 512 KB |
| `KEEP_ALIVE_TIMEOUT` | nein | Wert von Node | So viele Sekunden bleibt eine Verbindung ohne Anfrage offen. Ganze Zahl |
| `HEADERS_TIMEOUT` | nein | Wert von Node | So viele Sekunden hat eine Anfrage Zeit, ihre Kopfzeilen zu senden. Ganze Zahl |

`LISTEN_PID` und `LISTEN_FDS` setzt systemd, wenn es den Port für die App öffnet. Von Hand sind sie nicht nötig. `compose.yaml` reicht nur die Variablen weiter, die darin stehen.

Beim Bauen des Images ist keine dieser Angaben nötig. Dasselbe Image läuft auf beliebigen Domains.

## Hinter einem Proxy

`ORIGIN` genügt, und zwar mit der Adresse, die Gäste im Browser sehen. Host-Angaben aus der Anfrage, auch weitergeleitete wie `X-Forwarded-Host`, ignoriert die App. Anfragen, deren Adresse nicht zu `ORIGIN` passt, beantwortet sie mit 400. Der Proxy muss darum den Pfad weiterreichen, nicht die vollständige Adresse.

## Überwachung

`GET /healthz` antwortet mit 200, wenn die Datenbank erreichbar ist, sonst mit 503. Ist Postgres kurz weg, läuft die App weiter und verbindet sich von selbst neu.

Nach einem unerwarteten Fehler ausserhalb einer Anfrage beendet sich die App mit Exit-Code 1. Das Log nennt Art, Fehlercode und Stelle im Code, aber keine Meldung. `compose.yaml` startet die App danach neu. Ohne Compose `--restart unless-stopped` angeben.

## Beenden

Bei SIGTERM nimmt die App keine neuen Anfragen an, beantwortet die laufenden innert höchstens 30 Sekunden und schliesst dann die Verbindungen zur Datenbank. Docker bricht von sich aus schon nach 10 Sekunden ab, darum ohne Compose `docker stop --timeout 35` verwenden. `compose.yaml` wartet lange genug.

## Datenbank

- **Postgres:** Unterstützt sind die Hauptversionen, die das Postgres-Projekt noch pflegt. Getestet wird mit der ältesten und der neuesten, derzeit 15 und 19.
- **Migrationen** laufen bei jedem Start automatisch. Starten mehrere Container gleichzeitig, migriert einer, die anderen warten.
- **Scheitert eine Migration,** startet die App nicht. Alle Migrationen eines Starts laufen in einer Transaktion, die Datenbank bleibt also auf dem alten Stand. Nur wenn die Verbindung genau beim Abschluss abbricht, kann die Migration schon vollständig übernommen sein. Der nächste Start erkennt das. Das Log nennt den Fehlercode, wenn vorhanden mit Tabelle und Regel, oder dass die Verbindung abbrach. Gibt es keinen Code, etwa weil schon der Aufbau der Verbindung scheitert, steht dort `unknown error`. Mehr nennt es nicht, denn die vollständige Meldung kann Gästedaten enthalten.
- Die App liest die Migrationen aus dem Ordner `drizzle/` und muss aus dem Ordner gestartet werden, der ihn enthält.
- **Vor jedem Update** ein Backup der Datenbank anlegen.
