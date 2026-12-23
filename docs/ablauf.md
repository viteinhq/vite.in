# Arbeitsablauf

GitHub ist die einzige Quelle. Was dort nicht steht, gilt nicht.

## Von der Idee zum Hauptzweig
1. **Spezifikation** in `docs/specs/`. Ohne sie beginnt keine Umsetzung.
2. **Zweig** pro Paket, etwa `spec/0.3-datenbank`. Direkt auf `main` wird nie gearbeitet.
3. **Umsetzung** in kleinen Commits. Titel nach Conventional Commits, auf Englisch.
4. **Pull Request** mit ausgefüllter Vorlage. Jeder Abnahmepunkt ist belegt.
5. **Automatische Prüfungen** müssen grün sein.
6. **Unabhängige Prüfung** in einer neuen Sitzung: zuerst gegen die Spezifikation, dann `/security-review`. Beide Ergebnisse stehen im Pull Request.
7. **Kim führt zusammen.** Claude Code tut das nie selbst.

## Was wo dokumentiert ist

| Was | Wo | Wann nachgeführt |
| --- | --- | --- |
| Was das Projekt ist, wie man es startet | `README.md` | mit jeder Änderung am Start |
| Was in welcher Etappe kommt | `docs/roadmap.md` | wenn sich die Planung ändert |
| Was gebaut wird | `docs/specs/` | vor der Umsetzung |
| Warum etwas so ist | `docs/decisions/` | bei jedem Grundsatzentscheid |
| Risiken und Schutz | `docs/sicherheit/` | bei jeder neuen Eingabe, Berechtigung oder Schnittstelle |
| Einstellungen für Betreiber | `docs/betrieb.md` | mit jeder neuen Variable |
| Was sich geändert hat | `CHANGELOG.md` | mit jeder spürbaren Änderung |

Code und Dokumentation ändern sich im selben Pull Request. Gehört eine Änderung in keine Zeile der Tabelle, braucht sie keine Dokumentation.
