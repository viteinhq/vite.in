# 0005 Gestaltung

**Stand:** angenommen, 22.12.2026

**Entscheid:** «Plakat» ist das Gesicht von vite.in: Website, Verwaltung und erste Einladungsvorlage. «Papiergarten» und «Briefkarte» werden die weiteren Vorlagen in Etappe 1.

**Gründe:** Fällt in einem Chat sofort auf, braucht keine Illustrationen und lässt sich leicht abwandeln.

**Folgen**
- Verbindlich sind die Werte in `src/lib/ui/tokens.css`. Die Bilder in `docs/design/` zeigen die Absicht, nicht jedes Pixel.
- Gelb ist die Farbe der Marke, nicht der Knöpfe. Auf Weiss wäre es als Schrift oder Linie unlesbar. Handlungen sind blau.

**Ergänzt am 23.12.2026**
- Für genau vier Schriftpakete ist die Lizenz OFL-1.1 erlaubt: Archivo, Bricolage Grotesque, Bodoni Moda und Instrument Sans, alle von `@fontsource-variable`. Jede weitere Schrift braucht einen neuen Entscheid.
- Die neuen Farbwerte der drei Vorlagen gelten: überfahrener Knopf (`--invite-action-hover`), Platzhalter (`--invite-field-muted`) und Fehler (`--invite-danger` mit `--invite-on-danger`).
