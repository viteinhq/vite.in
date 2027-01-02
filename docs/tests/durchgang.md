# Durchgang von Hand

Protokoll zu [1.9](../specs/1.9-erstes-fest.md). Kim geht alle Abläufe auf echten Geräten durch, bevor das Paket freigegeben ist und echte Gäste kommen.

**Stand:** Das Paket ist auf `main`. Der Durchgang ist noch nicht gemacht, alle Felder sind leer. Die Freigabe durch Kim steht noch aus.

## Vorbereitung
- [ ] Die Instanz läuft nach [betrieb.md](../betrieb.md) über HTTPS, mit gesetztem `CREATE_CODE` und `OPERATOR_CONTACT`.
- [ ] Sie zeigt den Stand von `main`. `git rev-parse --short HEAD` auf dem Server nennt den Commit für die Tabelle unten. Neuere Stände bringt das [Update](../betrieb.md#update).
- [ ] Alle Angaben sind erfunden, auch Namen, Adressen und Bilder. Echte Gäste kommen erst, wenn dieser Durchgang gemacht ist und Kim das Paket freigegeben hat.
- [ ] Pro Spalte gibt es ein eigenes Event mit Beginn in einigen Wochen, damit sich die Geräte nicht stören. Für die Abläufe der Gäste dient ein privates Fenster oder ein zweites Gerät.
- [ ] Für S5 und S6 ist VoiceOver eingeschaltet, für S7 steht die Schriftgrösse auf 200 Prozent, für S8 ist die Verbindung gedrosselt, etwa mit «Langsames 4G» in den Entwicklerwerkzeugen von Chrome.

## Was geprüft wird

| Spalte | Womit | Gerät | System und Version | Browser und Version | Commit | Datum |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | iOS mit Safari | | | | | |
| S2 | Android mit Chrome | | | | | |
| S3 | Browser innerhalb von WhatsApp | | | | | |
| S4 | Nur Tastatur, ohne Maus | | | | | |
| S5 | VoiceOver auf iOS | | | | | |
| S6 | VoiceOver auf macOS | | | | | |
| S7 | Schriftgrösse 200 Prozent | | | | | |
| S8 | Langsame Verbindung | | | | | |

Öffnet WhatsApp Links im gewöhnlichen Browser des Geräts, steht das bei S3 unter «Browser und Version».

## Abläufe

In jedes Feld kommt genau eines davon:
- **ok:** ohne Hilfe beendet, und alles Gelesene stimmt.
- **M1, M2 …:** ein Mangel, beschrieben in der Tabelle [Mängel](#mängel).
- **–:** auf diesem Gerät nicht möglich, mit Grund in derselben Tabelle.

Ein leeres Feld heisst: noch nicht geprüft.

### Gastgeber

| Nr. | Ablauf | Worauf achten | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| H1 | Zugangscode eingeben | Zuerst einmal falsch: Die Meldung ist verständlich. Danach erscheint das leere Formular |  |  |  |  |  |  |  |  |
| H2 | Einladung erstellen | Formular ausfüllen, dazu «Mehr Einstellungen» öffnen. Einmal ein Feld falsch ausfüllen: Der Fehler ist auffindbar, alle Eingaben bleiben |  |  |  |  |  |  |  |  |
| H3 | Vorlage und Farbe wählen | Alle drei Vorlagen und eine andere Farbe |  |  |  |  |  |  |  |  |
| H4 | Vorschau ansehen | Sie zeigt, was eingegeben ist |  |  |  |  |  |  |  |  |
| H5 | Bearbeiten | Von der Vorschau zurück ins Formular, Titel ändern, speichern |  |  |  |  |  |  |  |  |
| H6 | Bild hochladen | Ein Foto direkt vom Gerät, mit Beschreibung |  |  |  |  |  |  |  |  |
| H7 | Bild entfernen | Danach ist es auch in der Vorschau weg |  |  |  |  |  |  |  |  |
| H8 | Fragen anlegen | Eine eigene Frage und jene nach Allergien und Essenswünschen |  |  |  |  |  |  |  |  |
| H9 | Fragen ändern | Text ändern, dann eine Frage löschen |  |  |  |  |  |  |  |  |
| H10 | Veröffentlichen | Danach stehen Einladungslink und Gastgeberlink da |  |  |  |  |  |  |  |  |
| H11 | Teilen | Kopieren, «Teilen …» und «Per WhatsApp» |  |  |  |  |  |  |  |  |
| H12 | Druckkarte | Seite öffnen, Druckansicht erscheint |  |  |  |  |  |  |  |  |
| H13 | Gästeliste ansehen | Personen und Antworten sind richtig gezählt |  |  |  |  |  |  |  |  |
| H14 | Gast eintragen | Mit einer Begleitperson |  |  |  |  |  |  |  |  |
| H15 | Antwort korrigieren | Von Ja auf Vielleicht |  |  |  |  |  |  |  |  |
| H16 | Gast entfernen | Mit Rückfrage |  |  |  |  |  |  |  |  |
| H17 | Liste herunterladen | Die Datei lässt sich öffnen, Umlaute stimmen |  |  |  |  |  |  |  |  |
| H18 | Antworten schliessen und öffnen | Die Einladung zeigt beides |  |  |  |  |  |  |  |  |
| H19 | Termin ändern | Datum verschieben, Text zum Verschicken ansehen |  |  |  |  |  |  |  |  |
| H20 | Event absagen | Mit Nachricht, die Einladung zeigt sie |  |  |  |  |  |  |  |  |
| H21 | Absage zurücknehmen | Die Einladung gilt wieder |  |  |  |  |  |  |  |  |
| H22 | Als Vorlage verwenden | Mit neuem Beginn. Das Formular öffnet sich mit den Hinweisen, und das alte Event ist unverändert |  |  |  |  |  |  |  |  |
| H23 | Event löschen | Mit Rückfrage. Als Letztes, nach den Abläufen der Gäste |  |  |  |  |  |  |  |  |

### Gast

| Nr. | Ablauf | Worauf achten | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | Mit Ja antworten | Mit einer Begleitperson und Antworten auf die Fragen |  |  |  |  |  |  |  |  |
| G2 | Mit Vielleicht antworten | Die Seite nach dem Senden nennt die Antwort |  |  |  |  |  |  |  |  |
| G3 | Mit Nein antworten | Fragen und Begleitung sind nicht mehr nötig |  |  |  |  |  |  |  |  |
| G4 | Kalendereintrag laden | Der Kalender öffnet sich mit richtigem Termin |  |  |  |  |  |  |  |  |
| G5 | Antwort ändern | Es entsteht keine zweite Antwort |  |  |  |  |  |  |  |  |
| G6 | Antwort bestätigen | Nach Ablauf H19, wenn der Termin verschoben ist |  |  |  |  |  |  |  |  |
| G7 | Antwort löschen | Mit Rückfrage |  |  |  |  |  |  |  |  |

### Beide

| Nr. | Ablauf | Worauf achten | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | Sprache wechseln | Auf Startseite und Einladung |  |  |  |  |  |  |  |  |
| B2 | Datenschutzseite lesen | Über die Fusszeile, aus einem halb ausgefüllten Formular. Es bleibt im ersten Tab erhalten |  |  |  |  |  |  |  |  |
| B3 | Unbekannter Link | `/e/gibt-es-nicht` öffnen. Die Seite erklärt, was los ist, und führt weiter |  |  |  |  |  |  |  |  |

## Vorschau in Chats

Den Einladungslink einer veröffentlichten Einladung verschicken. Erwartet sind Titel, Datum und Bild der Einladung. Die Vorschau erscheint oft schon beim Tippen.

| Chat | Gerät, System und Version | Version der App | Titel und Datum | Bild | Datum | Mangel |
| --- | --- | --- | --- | --- | --- | --- |
| WhatsApp auf iOS | | | | | | |
| WhatsApp auf Android | | | | | | |
| iMessage | | | | | | |

## Aus früheren Paketen

| Prüfung | Drucker, Gerät und Version | Ergebnis | Datum | Mangel |
| --- | --- | --- | --- | --- |
| Druckkarten auf A4, schwarzweiss gedruckt, QR-Code mit dem Handy gescannt ([1.6](../specs/1.6-teilen.md)) | | | | |

Den Import in Kalender hält [1.8](../specs/1.8-kalendereintrag.md) fest, mit eigener Tabelle. Ist er dort noch offen, dient dieselbe Instanz dafür.

## Mängel

| Nr. | Spalte und Ablauf | Was passiert ist | Schwere | Behoben mit (Commit) | Nochmals geprüft am |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

- **Mittel** ist ein Mangel, wenn jemand einen Ablauf nicht ohne Hilfe beendet oder etwas Falsches liest.
- **Hoch** ist er, wenn dabei Daten verloren gehen oder kein anderer Weg zum Ziel führt.
- **Tief** ist alles andere, etwa ein unschöner Umbruch.

Alle Mängel ab mittel werden vor der Freigabe behoben und auf demselben Gerät nochmals geprüft. Sicherheitsbefunde gehören nicht hierher, für sie gilt [pruefprozess.md](../sicherheit/pruefprozess.md). Hier stehen auch keine Links zu Einladungen, kein Zugangscode und keine Namen von Personen.

## Abschluss
- [ ] Alle Felder sind ausgefüllt.
- [ ] Kein Mangel ab mittel ist offen.
- [ ] Alle Events dieses Durchgangs sind gelöscht.
