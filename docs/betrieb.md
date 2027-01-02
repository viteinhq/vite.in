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
- Dauerhafte Dateien liegen nur unter `/data`. Ein dort eingebundener Ordner des Rechners muss dem Benutzer 65532 gehören. Dort liegen die Bilder der Einladungen und jene für Chats, siehe [Bilder](#bilder).
- Sonst schreibt der Container nirgends und läuft darum auch mit `--read-only`.
- Die Schriften liefert die App selbst aus. Ihre Lizenztexte und jene der Bibliotheken für Bilder und QR-Codes liegen unter `/app/licenses`.
- Das Image prüft `/healthz` selbst, `docker ps` zeigt das Ergebnis.
- Ohne Compose `--init` angeben, damit der Container auch während des Starts auf SIGTERM reagiert.

## Einstellungen

Alle Einstellungen kommen beim Start aus Umgebungsvariablen. Fehlt eine Pflichtangabe oder ist ein Wert in dieser Tabelle ungültig, startet die App nicht und nennt Variable, Grund und ein Beispiel.

| Variable | Pflicht | Standard | Regel |
| --- | --- | --- | --- |
| `ORIGIN` | ja | keiner | Öffentliche Adresse mit `http://` oder `https://`, ohne Pfad, etwa `https://example.com`. Alle Links beginnen damit, und nur Formulare von dieser Adresse werden angenommen |
| `DATABASE_URL` | ja | keiner | Postgres-Verbindung, etwa `postgres://USER:PASSWORD@localhost:5432/vitein` |
| `PORT` | nein | `3000` | Port, auf dem die App Anfragen annimmt, 1 bis 65535 |
| `RETENTION_DAYS` | nein | `30` | So viele Tage nach dem Event werden die Daten gelöscht, 1 bis 365. Eine Änderung gilt für neue Events und für solche, deren Beginn oder Ende sich danach ändert oder die danach veröffentlicht werden. Absagen und eine Absage zurücknehmen ändern das Datum der Löschung nicht. Andere Angaben ändern es ebenfalls nicht, ausser bei Entwürfen |
| `DATA_DIR` | nein | `/data` | Ordner für die Bilder der Einladungen, als vollständiger Pfad. Er muss bestehen und dem Benutzer der App gehören. Fehlt er, startet die App trotzdem, siehe [Bilder](#bilder) |
| `BODY_SIZE_LIMIT` | nein | `12M` | Grösste erlaubte Anfrage in Bytes, auch mit `K`, `M` oder `G`. Den Standard setzt das Image. Ohne Image gelten 512 KB. Formulare sind unabhängig davon auf 64 KB begrenzt, jene zum Erstellen und Bearbeiten einer Einladung auf 128 KB, der höhere Wert gilt nur für das Hochladen von Bildern. Sie dürfen 10 MB haben, bei einem kleineren Wert entsprechend weniger, ohne Image also 448 KB |
| `KEEP_ALIVE_TIMEOUT` | nein | Wert von Node | So viele Sekunden bleibt eine Verbindung ohne Anfrage offen. Ganze Zahl |
| `HEADERS_TIMEOUT` | nein | Wert von Node | So viele Sekunden hat eine Anfrage Zeit, ihre Kopfzeilen zu senden. Ganze Zahl |

`LISTEN_PID` und `LISTEN_FDS` setzt systemd, wenn es den Port für die App öffnet. Von Hand sind sie nicht nötig. `compose.yaml` reicht nur die Variablen weiter, die darin stehen.

Beim Bauen des Images ist keine dieser Angaben nötig. Dasselbe Image läuft auf beliebigen Domains.

## Hinter einem Proxy

`ORIGIN` genügt, und zwar mit der Adresse, die Gäste im Browser sehen. Host-Angaben aus der Anfrage, auch weitergeleitete wie `X-Forwarded-Host`, ignoriert die App. Anfragen, deren Adresse nicht zu `ORIGIN` passt, beantwortet sie mit 400. Der Proxy muss darum den Pfad weiterreichen, nicht die vollständige Adresse.

**Den Proxy keine Seiten komprimieren lassen.** Die App komprimiert ihre Dateien und die Seite der Einladung selbst. Alle anderen Seiten lässt sie absichtlich unkomprimiert, weil sie geheime Links enthalten können.

**Der Proxy muss mit der App HTTP/1.1 sprechen.** Nur so erkennt er, dass eine Gästeliste beim Herunterladen abgebrochen ist, und reicht sie nicht als vollständige Datei weiter. Caddy macht das von sich aus. nginx vor Version 1.29.7 braucht dafür die Zeile `proxy_http_version 1.1;`, siehe die [Dokumentation von nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_http_version).

**Adressen mit geheimen Links gehören nicht ins Log.** Wer eine Adresse unter `/h/` oder `/r/` liest, kann das Event verwalten oder die Antwort ändern. Die App schreibt diese Adressen nie ins Log. Der Proxy davor darf es auch nicht tun, weder im Zugriffslog noch bei Fehlern. Das betrifft die aufgerufene Adresse, das Ziel einer Weiterleitung in der Kopfzeile `Location`, etwa von `http://` auf `https://`, und die vorherige Adresse in der Kopfzeile `Referer`. Ein vollständiges Beispiel für [Caddy](https://caddyserver.com), das sich auch um das Zertifikat für HTTPS kümmert:

```caddyfile
{
	# Fehler, etwa wenn die App nicht antwortet.
	log {
		format filter {
			request>uri regexp "(?i)([/\\]|%(25)*(2f|5c))(h|r|%(25)*([46]8|[57]2))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
			request>headers>Referer delete
			resp_headers>Location regexp "(?i)([/\\]|%(25)*(2f|5c))(h|r|%(25)*([46]8|[57]2))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
		}
	}
}

example.com {
	# Zugriffslog. Ohne diesen Block schreibt Caddy keines.
	log {
		format filter {
			request>uri regexp "(?i)([/\\]|%(25)*(2f|5c))(h|r|%(25)*([46]8|[57]2))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
			request>headers>Referer delete
			resp_headers>Location regexp "(?i)([/\\]|%(25)*(2f|5c))(h|r|%(25)*([46]8|[57]2))([/\\]|%(25)*(2f|5c)).*" "/$4/-"
		}
	}
	reverse_proxy 127.0.0.1:3000
}
```

Caddy bricht eine Antwort von sich aus ab, wenn eine Minute lang nichts weitergeht ([`write_idle`](https://caddyserver.com/docs/caddyfile/options)). Mit diesem Beispiel kam die grösste Gästeliste, rund 10 MB, über Leitungen mit 90 bis 1000 kbit/s ganz an. Liest dagegen ein Empfänger über HTTP/2 selbst nur langsam, kann der Download nach einer Minute enden, und zwar als gescheitert und nicht als vollständig. Das hängt davon ab, wie viel er auf einmal annimmt (Fenster). Node mit einem Fenster von 4 MB verlor die Verbindung nach 61 Sekunden, curl und Node mit dem üblichen Fenster luden nach 150 bis 200 Sekunden noch.

Statt des geheimen Teils steht damit nur ein Strich im Log, etwa `/h/-` oder `/r/-`. Ein kodierter Buchstabe bleibt kodiert, aus `/%68/…` wird also `/%68/-`. Die Regel erkennt auch Grossbuchstaben (`/H/`), doppelte Schrägstriche, den umgekehrten Schrägstrich und Links in einer Abfrage (`?next=/h/…`). Vor und nach dem Buchstaben muss ein Trennzeichen stehen. Buchstabe und Trennzeichen dürfen mit Prozentzeichen kodiert sein (`/%68/`, `%2Fh%2F`). Mehrfach kodiert erkennt sie die Regel nur, wenn jedes Mal bloss das Prozentzeichen selbst neu kodiert wurde (`/%2568/`). Andere Kodierungen, etwa Base64, erkennt sie nicht. Bei einem anderen Proxy dieselben Pfade ausnehmen und danach prüfen: `/h/test` aufrufen, über `http://` und `https://`, mit laufender und mit gestoppter App, und in allen Logs nach `/h/test` suchen.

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
- **Backups** enthalten gelöschte Daten und Bilder, bis sie selbst ablaufen. Sie darum nur so lange aufbewahren wie nötig. Nach einer Wiederherstellung löscht der nächste Start alle Events, deren Frist inzwischen abgelaufen ist. Events, die ein Gastgeber vor der Frist gelöscht hat, sind dagegen wieder da, bis ihre Frist abläuft.
- **Heruntergeladene Gästelisten** liegen ausserhalb von vite.in. Die App löscht sie nicht, auch nicht nach Ablauf der Frist. Gastgeber sehen diesen Hinweis neben dem Knopf.
- **Aufgaben** plant [pg-boss](https://github.com/timgit/pg-boss) in derselben Datenbank, im Schema `pgboss`. Seine Tabellen enthalten keine Angaben zu Events oder Gästen. Kann pg-boss nicht starten, läuft die App trotzdem, schreibt `A background job failed` ins Log und versucht es spätestens jede Minute erneut. Bis dahin löscht nur der Start. Dieselbe Zeile wiederholt sich auch, wenn die Datenbank im Betrieb ausfällt, mehrmals pro Minute, bis sie wieder da ist. Danach arbeitet pg-boss von selbst weiter.

## Bilder

- **Ordner:** Die Bilder der Einladungen liegen in `DATA_DIR`, im Image also unter `/data`. `compose.yaml` legt dafür das Volume `files` an. Ein eigener Ordner des Rechners muss dem Benutzer 65532 gehören, etwa mit `sudo chown 65532:65532 ORDNER` und `sudo chmod 700 ORDNER`. Die Dateien gibt nur die App heraus, der Proxy braucht keinen Zugriff auf den Ordner. Er enthält Bilder von Gästen und Gastgebern und gehört darum nie in einen öffentlichen Ordner eines Webservers.
- **Platz:** Pro Event höchstens ein Bild in zwei Grössen, zusammen meist unter 1 MB. Das Original speichert die App nicht. Dazu kommt pro veröffentlichtem Event ein Bild für Chats mit höchstens 300 KB.
- **Speicher:** Zwei Bilder verarbeitet die App gleichzeitig, jedes in einem eigenen Prozess. Ein gewöhnliches Foto braucht dafür rund 100 bis 160 MB, die anspruchsvollsten Bilder innerhalb der Grenzen von 50 Millionen Bildpunkten, 30'000 pro Seite, 200 Millionen Byte ohne Kompression und 4 MB für das Farbprofil gemessen bis rund 640 MiB auf arm64 und rund 670 MiB auf x64 (emuliert). Dazu kommen bis zu vier Uploads, die gleichzeitig im Speicher der App liegen. Unter dieser Last wächst sie bis auf rund 500 MiB. Für eine öffentliche Instanz darum 2 GB Arbeitsspeicher einplanen: Gemessen mit je 20 gleichzeitigen Uploads der anspruchsvollsten Bilder belegt der Container zusammen höchstens 1554 MiB, und 1692 MiB, wenn daneben 32 Downloads der grössten Gästeliste laufen. Diese Werte sind nur auf arm64 gemessen. Mit 1 GB gelingen gewöhnliche Fotos auch unter dieser Last, die anspruchsvollsten Bilder dagegen kaum. Sind weniger als 64 MiB frei, beendet sich der Prozess für das Bild selbst, und unter 128 MiB beginnt keiner. Laufen zwei, endet zuerst der grössere. Bis dessen Speicher wieder frei ist, arbeitet der andere weiter, solange noch 32 MiB frei sind. Als frei gilt, was sowohl der Container bis zu seiner Grenze als auch der Server noch hat, samt Swap. Dann scheitert nur das betroffene Hochladen, und das Log nennt `A picture could not be processed (signal SIGKILL)` oder `(not enough memory)`. Die Grenze des Containers kennt die App nur mit cgroup v2, dem Standard aller aktuellen Systeme, und nur, wenn sie am Container selbst gesetzt ist, nicht an einer Gruppe darüber. Reicht der Speicher auch für die App selbst nicht, endet sie, und `compose.yaml` startet sie neu.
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
