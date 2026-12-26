# 0008 Bilder für Chats und QR-Codes

**Stand:** 26.12.2026, Auswahl aus Paket 1.6. Gilt, sobald das Paket zusammengeführt ist.

**Entscheid:** `harfbuzzjs` (MIT) wandelt Titel und Datum in Umrisse um. `sharp`, das für die eigenen Bilder schon da ist, macht daraus das JPEG. Den QR-Code berechnet `uqr` (MIT). `satori` und `@resvg/resvg-js` kommen nicht dazu.

**Gründe:** Nur dieser Weg meldet zuverlässig, dass einer Schrift Zeichen fehlen. Genau davon hängt ab, ob das Bild ohne Text gilt. Verglichen am 26.12.2026:

| | `sharp` allein | `satori` und `@resvg/resvg-js` | `harfbuzzjs` und `sharp` |
| --- | --- | --- | --- |
| Fehlende Zeichen | nicht erkennbar, es erscheint irgendetwas | verschwinden ohne Meldung | werden genau gemeldet |
| Schrift aus der Datei | im Image ja. Auf macOS nahm es ohne Meldung eine Schrift des Systems | ja, nur feste Schnitte | ja |
| Netz | keines | keines, solange die App es nicht anbietet | keines |
| Zusätzliche Grösse | keine | rund 33 MB, zehn weitere Pakete | 1,3 MB, keine weiteren Pakete |
| arm64 und x64 | ja | eigenes Binärpaket je System | dieselbe Datei (WebAssembly) |
| Lizenz | schon geprüft | MPL-2.0 | MIT |
| Pflege | aktiv | `satori` aktiv, `resvg-js` seit Langem nur mit Vorabversionen | Teil des Projekts HarfBuzz |

Zeilenumbruch und Grösse der Schrift berechnet die App selbst, rund 100 Zeilen. Dafür passt ein Titel mit 120 Zeichen immer an seinen Platz.

**Folgen**
- Die Zeichnung enthält nur Formen, nie Text aus der Einladung. Ein Titel kann darum in ihr nichts auslösen.
- Drei feste Schnitte von Archivo, Bricolage Grotesque und Bodoni Moda liegen in `src/lib/server/fonts/`, mit Herkunft und Lizenztext. Es sind dieselben Schriften wie in [0005](0005-gestaltung.md), nur nicht als Paket.
- Ändert sich eine Vorlage, muss ihre Zeichnung in `src/lib/server/preview-drawing.ts` mitziehen. Farben und die Bilder des Papiergartens kommen von selbst aus der Vorlage.
- `jsqr` (Apache-2.0) liest in den Tests QR-Codes. Es ist nur beim Entwickeln dabei.
