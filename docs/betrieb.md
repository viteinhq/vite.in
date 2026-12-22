# Betrieb

Alle Einstellungen für Betreiber. Paket 0.2 ergänzt die übrigen, Grundlage ist `docs/specs/0.2-konfiguration-und-image.md`.

## Einstellungen

Alle Einstellungen kommen beim Start aus Umgebungsvariablen. Fehlt eine Pflichtangabe oder ist ein Wert ungültig, startet die App nicht und nennt Variable, Grund und ein Beispiel.

| Variable | Pflicht | Standard | Regel |
| --- | --- | --- | --- |
| `DATABASE_URL` | ja | keiner | Postgres-Verbindung, etwa `postgres://USER:PASSWORD@localhost:5432/vitein` |
| `RETENTION_DAYS` | nein | `30` | So viele Tage nach dem Event werden die Daten gelöscht, 1 bis 365. Eine Änderung gilt für neue Events und für solche, deren Datum oder Status sich danach ändert |

## Datenbank

- **Postgres:** Unterstützt sind die Hauptversionen, die das Postgres-Projekt noch pflegt. Getestet wird mit der ältesten und der neuesten, derzeit 15 und 19.
- **Migrationen** laufen bei jedem Start automatisch. Starten mehrere Container gleichzeitig, migriert einer, die anderen warten.
- **Scheitert eine Migration,** startet die App nicht. Alle Migrationen eines Starts laufen in einer Transaktion, die Datenbank bleibt also auf dem alten Stand. Das Log nennt nur den Fehlercode, denn die vollständige Meldung kann Gästedaten enthalten.
- Die App liest die Migrationen aus dem Ordner `drizzle/` und muss aus dem Ordner gestartet werden, der ihn enthält.
- **Vor jedem Update** ein Backup der Datenbank anlegen.
