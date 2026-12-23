# Bedrohungsmodell

**Stand:** Etappe 0. Jede neue Eingabe, Berechtigung oder Schnittstelle ergänzt diese Liste.

**Schützenswert:** Gästedaten, Verwaltung eines Events, geheime Links, Ruf der Domain, Verfügbarkeit.

| Nr. | Angriff | Schutz | Nachweis |
| --- | --- | --- | --- |
| B1 | Fremder rät oder findet einen geheimen Link | 256 Bit Zufall, nur Hash gespeichert, keine Tokens im Log | 0.4 |
| B2 | Gastgeber A greift auf Event B zu | Recht hängt am Token, Prüfung bei jeder Anfrage | 0.4 |
| B3 | Gast schleust Code in Name oder Notiz ein | Ausgabe nur als Text, Content-Security-Policy | 0.4 |
| B4 | Fremde Website sendet Formulare ab | Prüfung der Herkunft gegen `ORIGIN`, `SameSite=Lax` | 0.2, `tests/security/origin.test.ts`, `tests/image/image.test.ts`. `SameSite` der Sprach-Cookies: 0.6, `tests/security/language.test.ts` |
| B5 | Gefälschte Adresse in Host-Header oder Request-Zeile verändert Links | Adresse kommt nur aus `ORIGIN`, ohne diese Angabe startet die App nicht. Anfragen, deren Adresse nicht dazu passt, erhalten Status 400 | 0.2, `tests/security/origin.test.ts`, `tests/image/image.test.ts` |
| B6 | Gästedaten bleiben nach der Frist liegen | Tägliche Löschung, Lauf bei jedem Start. Ab 3.2 bleibt von einer Meldung ein Rest ohne Personendaten, dazu höchstens 24 Stunden die Adresse für eine wartende Nachricht | 0.7 |
| B7 | Falsche Uhr oder Frist löscht zu viel | Uhrenvergleich, Frist wirkt nicht rückwirkend | 0.7 |
| B8 | Personendaten gelangen über Fehlermeldungen ins Log | `handleError` loggt nur Art, Fehlercode, Tabelle, Regel, Route und Stelle im Code, nie Meldung oder `detail`. Fehler, die niemand abfängt, loggt die App ebenso, aber ohne Route, und endet dann mit Exit-Code 1. Das gilt auch, während die App noch startet. Lässt sich ein Fehler nicht auslesen, steht nur ein fester Text im Log. Passt der Stack nicht mehr zur Meldung, fehlen die Stellen im Code | `src/lib/server/log.test.ts`, `src/lib/server/db/migrate.test.ts`, `tests/security/process-errors.test.ts`, `tests/image/image.test.ts`. Token und Hash: 0.4 |
| B9 | Manipuliertes Paket in der Lieferkette | Lockdatei, sieben Tage Wartefrist für neue Versionen, keine ungeprüften Installationsskripte, Actions auf Commit-Hash fixiert | 0.8, `tests/security/workflows.test.ts`, `tests/security/supply-chain.test.ts` |
| B10 | Zugangsdaten landen im Repo | Suche vor dem Push und bei jedem Pull Request. Kann Git die Commits nicht lesen, bricht der Push ab | 0.8, `tests/security/pre-push.test.ts`, `tests/security/secret-scan.test.ts` |
| B11 | Massenhaft Events oder Antworten | Obergrenze pro Event ab 0.7. **Offen:** Limits pro Absender, Etappe 3. `CREATE_CODE` aus 1.9 schützt bis dahin nur das Erstellen, und nur, wenn er gesetzt ist. Für E-Mails gelten ab 2.7 eigene Grenzen | offen |
| B12 | Einladung dient als Phishing-Seite | **Offen:** Meldeknopf und Sperre, Etappe 3. `CREATE_CODE` aus 1.9 begrenzt bis dahin, wer Einladungen erstellt, sofern er gesetzt ist | offen |
| B13 | Fremder Pull Request missbraucht die Rechte eines Workflows | Kein `pull_request_target` und kein `workflow_run`, Standard `contents: read`, weitere Rechte nur pro Job | 0.8, `tests/security/workflows.test.ts` |
| B14 | Fremder Zweig führt beim lokalen Auschecken eigene Git-Hooks aus | Der Hook liegt als Kopie im Git-Ordner, Git führt nichts aus `.githooks/` aus. **Grenze:** `pnpm install` und andere Befehle auf einem fremden Zweig führen dessen Code aus. Darum fremde Zweige zuerst auf GitHub lesen | 0.8, `tests/security/install-hooks.test.ts` |
| B15 | Passwort der Datenbank oder Gästedaten gelangen beim Start ins Log | Meldungen nennen nie den Wert von `DATABASE_URL`, von Datenbankfehlern nur Code, Tabelle und Regel oder dass die Verbindung abbrach | 0.3, `tests/security/start-errors.test.ts`, `tests/db/start.test.ts`, `src/lib/server/db/migrate.test.ts` |
| B16 | `/healthz` verrät Fremden Interna oder blockiert bei hängender Datenbank | Antwort nur `ok` oder `unavailable`, Zeitlimit pro Abfrage | 0.2, `tests/security/origin.test.ts`, `tests/image/image.test.ts` |
| B17 | Angreifer führt Code in der App aus und übernimmt den Container | Kein Root, keine Shell, Code nicht beschreibbar. `compose.yaml` entzieht zusätzlich alle Sonderrechte und macht das Dateisystem schreibgeschützt | 0.2, `tests/image/image.test.ts` |
| B18 | Datenbank eines Betreibers ist mit einem bekannten Passwort oder direkt aus dem Internet erreichbar | Kein Standardpasswort, `compose.yaml` veröffentlicht den Port von Postgres nicht und den der App nur lokal | 0.2, `tests/image/compose.test.ts` |
| B19 | Die Sprachwahl unter `/locale` leitet auf eine fremde Website weiter | Das Ziel muss zur eigenen Adresse gehören, weitergeleitet wird immer auf die vollständige Adresse | 0.6, `tests/security/language.test.ts` |
| B20 | Gefälschte Sprachangabe in Cookie, Formular oder `Accept-Language` schleust Code in die Seite ein | Nur bekannte Sprachen gelangen in die Seite. Die Cookies sind `HttpOnly` und enthalten nur die Sprache | 0.6, `tests/security/language.test.ts` |
| B21 | Text in Issues, Kommentaren oder fremdem Code gibt den KI-Agenten der Entwicklung Anweisungen | Für die Agenten ist solcher Text Inhalt, nie Auftrag. Nur Kim führt zusammen, `main` ist geschützt. **Grenze:** Die Regel ist eine Anweisung an ein Sprachmodell, keine technische Sperre | `.claude/skills/leitung/SKILL.md`, `.claude/agents/builder.md`, 3.4 |
| B26 | Seite für die Entwicklung ist beim Betreiber erreichbar | Die Musterseite unter `src/routes/dev/` gelangt nicht in den Build des Images | 0.5, `tests/image/image.test.ts` |
| B27 | Schriften oder andere Teile einer Einladung verraten Gäste an fremde Server | Der eigene Server liefert alles aus | 0.5, `tests/e2e/ui.test.ts`, `tests/image/image.test.ts` |

B11 und B12 müssen vor dem öffentlichen Gratisdienst geschlossen sein.
