# Einstellungen auf GitHub

Diese Schritte kann nur Kim ausführen. Grundlage ist [Spezifikation 0.8](../specs/0.8-github-und-sicherheit.md). Die Beschriftungen auf GitHub ändern sich gelegentlich, massgebend ist der Sinn.

## 1. Vor dem ersten Pull Request mit `security.yml`

Unter **Settings > Advanced Security**:

1. **Private vulnerability reporting:** einschalten. Das Repo ist öffentlich, und `SECURITY.md` verweist bereits darauf.
2. **Dependabot alerts** und **Dependabot security updates:** einschalten. Sicherheitskorrekturen kommen so ohne die Wartefrist von Dependabot.
3. **CodeQL analysis:** Das «Default setup» muss ausgeschaltet sein. Die Analyse läuft über `security.yml`, beides zusammen geht nicht.

Unter **Settings > Actions > General > Workflow permissions**: **Read repository contents and packages permissions** wählen und das Erstellen und Freigeben von Pull Requests durch Actions ausgeschaltet lassen.

Unter **Settings > Actions > General > Approval for running fork pull request workflows**: **Require approval for all external contributors** wählen. Workflows aus fremden Pull Requests laufen dann erst nach Freigabe durch Kim.

## 2. Schutz von `main`

Zuerst den Pull Request zu 0.8 öffnen und warten, bis alle Prüfungen einmal gelaufen sind. Erst dann bietet GitHub ihre Namen zuverlässig zur Auswahl an.

**Settings > Rules > Rulesets > New ruleset > New branch ruleset**

| Feld | Wert |
| --- | --- |
| Ruleset name | `main` |
| Enforcement status | **Active** |
| Bypass list | leer lassen. Nur so gelten die Regeln auch für Administratoren. |
| Target branches | **Add target > Include default branch** |
| Restrict deletions | ein |
| Block force pushes | ein |
| Require a pull request before merging | ein |
| – Required approvals | `0`, da Kim allein arbeitet |
| – Require conversation resolution before merging | ein |
| Require status checks to pass | ein |
| – Require branches to be up to date before merging | ein |

Als Pflichtprüfungen diese Namen hinzufügen, jeweils mit der Quelle **GitHub Actions**:

- `check`
- `Secrets`
- `Dependencies`
- `Static analysis`
- `Docker image`

`Report weekly findings` gehört nicht dazu, dieser Schritt läuft nur wöchentlich. Wird ein Job in den Workflows umbenannt, muss auch der Name hier angepasst werden. Sonst wartet jeder Pull Request endlos.

Alle anderen Regeln bleiben aus. Zum Schluss **Create** wählen.

## 3. Nachweise für die Abnahme

Jeden Test-Pull-Request danach schliessen, ohne ihn zusammenzuführen, und den Zweig löschen.

| Abnahmepunkt | Vorgehen | Erwartet |
| --- | --- | --- |
| Direkter Push auf `main` | Auf einem aktuellen lokalen `main`: `git commit --allow-empty -m "test: direct push"`, dann `git push origin main`. Danach den lokalen Commit wieder entfernen. | GitHub weist den Push ab |
| Erfundener Zugangsschlüssel | Datei mit `ghp_` und 36 zufälligen Zeichen im Webeditor von GitHub auf einem neuen Zweig anlegen. Lokal hält der Hook den Push auf. | `Secrets` ist rot |
| Verwundbare Abhängigkeit | Zweig mit `pnpm add lodash@4.17.15` | `Dependencies` ist rot |
| Fehlschlagender Test | Zweig mit einer falschen Erwartung in `src/lib/brand.test.ts` | `check` ist rot, Zusammenführen gesperrt |

Hält GitHub den erfundenen Schlüssel schon beim Speichern auf, die Warnung für diesen Test als Testwert bestätigen.

Bildschirmfotos des Rulesets, der Seite **Advanced Security** und der vier Ergebnisse dem Pull Request beilegen.
