# Arbeitsablauf

GitHub ist die einzige Quelle für Code, Spezifikationen und Entscheide. Was dort nicht steht, gilt nicht. Nur der Arbeitsstand der Leitung und die Prüfberichte liegen lokal, siehe unten.

## Wer was macht
Kim arbeitet mit einer einzigen Sitzung von Claude Code, der Leitung. Kim startet sie mit `/leitung`. Die Leitung plant, vergibt Aufträge an Subagenten, beurteilt die Ergebnisse und legt Kim Entscheide vor. Sie schreibt selbst keinen Produktcode.

| Subagent | Aufgabe |
| --- | --- |
| `builder` | setzt eine Spezifikation oder eine Liste von Befunden um, in einer eigenen Arbeitskopie |
| `spec-reviewer` | prüft jede Anforderung und jeden Abnahmepunkt gegen Code und Tests |
| `security-reviewer` | sucht Schwachstellen und gleicht mit dem Bedrohungsmodell ab |
| `attacker` | greift die lokal gestartete App mit echten Anfragen an |

Wer baut, prüft nicht. Jede Prüfung macht ein neuer Subagent. Die Anweisungen stehen in `.claude/agents/`, der Ablauf der Leitung in `.claude/skills/leitung/SKILL.md`.

## Von der Idee zum Hauptzweig
1. **Spezifikation** in `docs/specs/`. Ohne sie beginnt keine Umsetzung.
2. **Zweig** pro Paket, etwa `spec/0.3-datenbank`. Direkt auf `main` wird nie gearbeitet.
3. **Umsetzung** in kleinen Commits. Titel nach Conventional Commits, auf Englisch.
4. **Unabhängige Prüfung** durch `spec-reviewer` und `security-reviewer`, bei 0.4, 0.7, 2.4, 2.5, 2.7 und 3.2 zusätzlich durch den `attacker`. Kritische, hohe und mittlere Befunde gehen zurück an den `builder`. Danach prüfen neue Subagenten.
5. **Pull Request** mit ausgefüllter Vorlage. Jeder Abnahmepunkt ist belegt. Zur Prüfung steht dort nur, dass sie stattfand und wie viele Befunde offen sind.
6. **Automatische Prüfungen** müssen grün sein.
7. **Kim führt zusammen.** Claude Code tut das nie selbst.

Berichte und Befunde liegen in `.claude/lokal/`, nur auf Kims Rechner. Beschreibungen von Schwachstellen und Angriffswegen kommen nie in Pull Requests, Issues, Commits oder Kommentare, auch nicht solche in fremder Software.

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
