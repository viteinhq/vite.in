# 0001 Technik

**Stand:** angenommen, 22.12.2026

**Entscheid:** Eine SvelteKit-3-App auf Node, Postgres als einziger weiterer Dienst, ausgeliefert als ein Docker-Image.

**Gründe**
- Die Gästeseite wird auf dem Server gerendert und bleibt leicht.
- Ein Prozess und eine Datenbank sind für Self-Hoster überschaubar.
- Der gehostete Dienst nutzt dasselbe Image. Was wir ausliefern, betreiben wir selbst.

**Bausteine:** Drizzle für den Datenbankzugriff, pg-boss für Hintergrundaufgaben in Postgres, Paraglide für Übersetzungen, Svelte-Styles mit CSS-Variablen.

**Nicht gewählt:** separates Backend, Redis, Cloudflare Workers, Tailwind, SQLite. Eine zweite Datenbank würde jede Abfrage und Migration doppelt kosten.

**Risiko:** Drizzle 1.0 ist noch ein Release Candidate. Wir starten damit. Das erste Release erscheint erst mit der stabilen Version.
