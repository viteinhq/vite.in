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

**Ergänzt am 24.12.2026, am selben Tag von Kim auf einem echten Handy freigegeben**
- Jede Vorlage hat drei feste Farbvarianten. Die erste ist die bisherige. Die sechs neuen stammen aus Paket 1.2, mit diesen Hauptfarben:

| Variante | Fläche | Schrift | Formular | Akzent | Knopf | Szene |
| --- | --- | --- | --- | --- | --- | --- |
| Plakat, Kobalt | `#1b34d1` | `#ffffff` | `#f6f1e4` | `#ffd60a` | `#1b34d1` | `#1b34d1` |
| Plakat, Rosa | `#ffb3d2` | `#2a0713` | `#8f0a2f` | `#a8002f` | `#ffb3d2` | `#ffb3d2` |
| Papiergarten, Tag | `#d5ebb4` | `#17382b` | `#fffaf0` | `#9a1650` | `#a3195b` | `#bfe4f2` |
| Papiergarten, Abendrot | `#43163a` | `#fff3e2` | `#fff0dc` | `#ffcf8a` | `#b4232f` | `#ff9f7a` |
| Briefkarte, Salbei | `#fdfcf6` | `#26382c` | `#cbd6c1` | `#8c4316` | `#26382c` | `#fdfcf6` |
| Briefkarte, Mitternacht | `#fbf5e6` | `#1a2140` | `#1a2140` | `#7d5512` | `#e3bd6b` | `#fbf5e6` |

- Der «Papiergarten» in der ersten Variante erhält einen Nachthimmel (`#163f66`) und einen Mond (`#ffe9a8`).
- Alle Werte stehen in `src/lib/ui/tokens.css`. Der Kontrasttest deckt alle neun Varianten ab.
