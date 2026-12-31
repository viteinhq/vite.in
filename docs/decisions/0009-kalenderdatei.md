# 0009 Datei für Kalender

**Stand:** 26.12.2026, Auswahl aus Paket 1.8. Gilt, sobald das Paket zusammengeführt ist.

**Entscheid:** Die App schreibt die `.ics`-Datei selbst, ohne neue Abhängigkeit im Betrieb. Die Datei hat **keine** `METHOD`. In den Tests liest sie ein unabhängiger Parser, `ical.js`.

**Gründe für die Datei ohne `METHOD`**
- Ohne `METHOD` ist die Datei eine Kopie des Termins und keine Nachricht darüber. Das sagt [RFC 5545, Abschnitt 3.7.2](https://www.rfc-editor.org/rfc/rfc5545#section-3.7.2): Fehlt die Angabe, darf kein Programm eine Terminabsprache annehmen.
- `PUBLISH` und `CANCEL` verlangen nach [RFC 5546, Abschnitte 3.2.1 und 3.2.5](https://www.rfc-editor.org/rfc/rfc5546#section-3.2.1) genau einen `ORGANIZER`, also eine Adresse. vite.in kennt keine und soll keine erfinden. Ohne `ORGANIZER` wäre die Datei ungültig.
- Outlook behandelt eine Datei ohne `METHOD` wie eine mit `PUBLISH`, siehe [MS-STANOICAL, V0078 und V0080](https://learn.microsoft.com/en-us/openspecs/exchange_standards/ms-stanoical/5a9faf28-cab6-476b-9697-163c4fc65aa7). Weglassen kostet dort also nichts.
- Google und Apple beschreiben den Import, aber weder `METHOD` noch den zweiten Import, siehe [Hilfe von Google](https://support.google.com/calendar/answer/37118) und [Handbuch von Apple](https://support.apple.com/guide/calendar/import-or-export-calendars-icl1023/mac). Das klärt der Test von Hand in [1.8](../specs/1.8-kalendereintrag.md).

**Folgen**
- Eine Absage steht als `STATUS:CANCELLED` in der Datei und zusätzlich im Titel.
- `DTSTAMP` ist ohne `METHOD` der Zeitpunkt der letzten Änderung und nicht jener des Abrufs. Darum erhalten alle dieselbe Datei.
- `ical.js` (MPL-2.0, Version 2.2.1 vom 8.8.2025, keine weiteren Pakete, kein Installationsskript) ist nur beim Entwickeln dabei und nicht im Image.
