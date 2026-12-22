# Sicherheitsprüfung

Kein einzelner Schritt genügt. Jede Stufe fängt andere Fehler.

| Stufe | Wann | Was | Blockiert |
| --- | --- | --- | --- |
| 1 Automatik | jeder Pull Request | Geheimnisse, bekannte Lücken in Abhängigkeiten, statische Analyse, Docker-Image, Lizenzen | ja |
| 2 Angriffstests | jeder Pull Request | `tests/security/`: fremde Rechte, Einschleusung, gefälschte Header, Löschung | ja |
| 3 Prüfung durch Claude Code | jeder Pull Request | `/security-review` in neuer Sitzung, dazu Abgleich mit dem Bedrohungsmodell | ab Schweregrad hoch |
| 4 Freigabe durch Kim | Links, Rechte, Uploads, Löschung, E-Mail | Befunde und Tests ansehen | ja |
| 5 Laufend | wöchentlich | Neue Lücken in Abhängigkeiten und Image auf `main` | erzeugt ein Issue |
| 6 Fachperson | vor dem öffentlichen Gratisdienst | Unabhängige Prüfung durch einen Menschen mit Erfahrung in Websicherheit | ja |

## Umgang mit Befunden
- **Kritisch oder hoch:** vor dem Zusammenführen beheben.
- **Mittel:** beheben oder mit Begründung und Frist als Issue festhalten.
- **Tief:** als Issue sammeln.
- Jeder behobene Fehler erhält zuerst einen Test, der ihn nachweist.
- Ausnahmen stehen mit Grund und Ablaufdatum in `docs/sicherheit/ausnahmen.md`.
- Ein ausnutzbarer Fehler in einer veröffentlichten Version kommt nie in ein öffentliches Issue, sondern in eine private Sicherheitsmeldung auf GitHub.

## Grenze
`/security-review` ist eine KI-Prüfung. Sie findet viel, beweist aber nichts. Darum gibt es die Stufen 2, 4 und 6.
