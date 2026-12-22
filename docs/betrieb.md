# Betrieb

Alles für Betreiber: Start, Einstellungen, Betrieb.

## Einstellungen

Alle Einstellungen kommen beim Start aus Umgebungsvariablen. Fehlt eine Pflichtangabe oder ist ein Wert ungültig, startet die App nicht und nennt Variable, Grund und ein Beispiel.

| Variable | Pflicht | Standard | Regel |
| --- | --- | --- | --- |
| `ORIGIN` | ja | keiner | Öffentliche Adresse mit `http://` oder `https://`, ohne Pfad, etwa `https://example.com`. Alle Links beginnen damit, und nur Formulare von dieser Adresse werden angenommen |
| `DATABASE_URL` | ja | keiner | Postgres-Verbindung, etwa `postgres://USER:PASSWORD@localhost:5432/vitein` |
| `PORT` | nein | `3000` | Port, auf dem die App Anfragen annimmt, 1 bis 65535 |
| `RETENTION_DAYS` | nein | `30` | So viele Tage nach dem Event werden die Daten gelöscht, 1 bis 365. Eine Änderung gilt für neue Events und für solche, deren Datum oder Status sich danach ändert |
| `BODY_SIZE_LIMIT` | nein | `12M` | Grösste erlaubte Anfrage in Bytes, auch mit `K`, `M` oder `G`. Den Standard setzt das Image. Ohne Image gelten 512 KB |

Beim Bauen des Images ist keine dieser Angaben nötig. Dasselbe Image läuft auf beliebigen Domains.

## Hinter einem Proxy

`ORIGIN` genügt, und zwar mit der Adresse, die Gäste im Browser sehen. Host-Angaben aus der Anfrage, auch weitergeleitete wie `X-Forwarded-Host`, ignoriert die App.

## Überwachung

`GET /healthz` antwortet mit 200, wenn die Datenbank erreichbar ist, sonst mit 503. Ist Postgres kurz weg, läuft die App weiter und verbindet sich von selbst neu.

## Beenden

Bei SIGTERM nimmt die App keine neuen Anfragen an, beantwortet die laufenden innert höchstens 30 Sekunden und schliesst dann die Verbindungen zur Datenbank. Docker bricht von sich aus schon nach 10 Sekunden ab, darum `docker stop --timeout 35` verwenden.

## Datenbank

- **Postgres:** Unterstützt sind die Hauptversionen, die das Postgres-Projekt noch pflegt. Getestet wird mit der ältesten und der neuesten, derzeit 15 und 19.
- **Migrationen** laufen bei jedem Start automatisch. Starten mehrere Container gleichzeitig, migriert einer, die anderen warten.
- **Scheitert eine Migration,** startet die App nicht. Alle Migrationen eines Starts laufen in einer Transaktion, die Datenbank bleibt also auf dem alten Stand. Das Log nennt nur den Fehlercode, denn die vollständige Meldung kann Gästedaten enthalten.
- Die App liest die Migrationen aus dem Ordner `drizzle/` und muss aus dem Ordner gestartet werden, der ihn enthält.
- **Vor jedem Update** ein Backup der Datenbank anlegen.
