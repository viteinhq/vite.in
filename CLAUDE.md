# vite.in

Einladungen ohne Konto, selbst hostbar. Produkt: @docs/product.md

## Befehle
- Installieren: `pnpm install`
- Schnellprüfung (Format, Lint, Typen, Unit-Tests): `pnpm check:quick`
- Alles, inklusive Datenbank- und Browser-Tests: `pnpm check`
- Einzelne Testdatei: `pnpm vitest run pfad/zur/datei.test.ts`

Die Befehle entstehen mit Spezifikation 0.1.

## Arbeitsweise
- Ablauf und Dokumentation: `docs/ablauf.md`. Immer auf einem Zweig arbeiten und einen Pull Request öffnen. Nie auf `main` pushen, nie selbst zusammenführen.
- Bei neuen Eingaben, Rechten oder Schnittstellen `docs/sicherheit/bedrohungsmodell.md` und `tests/security/` ergänzen.
- Vor jeder Aufgabe die passende Datei in `docs/specs/` lesen. Fehlt eine Angabe, nachfragen statt raten.
- Nur den Umfang der Spezifikation bauen. Ideen darüber hinaus am Ende nennen, nicht umsetzen.
- Fertig heisst: jeder Punkt unter «Abnahme» ist belegt, mit Befehl und Ausgabe oder Bildschirmfoto.
- Grundsatzentscheide stehen in `docs/decisions/`. Abweichungen brauchen zuerst einen neuen Eintrag.

## Sprache
- Code, Kommentare, Commits und Tests: Englisch.
- Planung unter `docs/`: Deutsch, bis das Repo öffentlich wird.
- Texte in der Oberfläche: nie direkt im Code, immer über die Übersetzungen (Deutsch in Schweizer Schreibweise ohne ß, und Englisch).

## Stolperfallen
- SvelteKit 3 unterscheidet sich von älteren Beispielen: Konfiguration in `vite.config.ts`, Importe über `#lib`. Im Zweifel die Svelte-Dokumentation über das Svelte-Plugin lesen.
- `paths.origin` nie setzen. Sonst ignoriert der Server die Umgebungsvariable `ORIGIN`, und ein Image läuft nicht mehr auf beliebigen Domains.
- Geheime Links nie loggen, nie in Fehlermeldungen oder Tests mit echten Werten ausgeben.
