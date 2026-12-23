# Roadmap

**Stand:** 23.12.2026. Etappen haben keine Termine. Eine Etappe beginnt, wenn das Tor der vorherigen erreicht ist und Kim die Spezifikationen freigegeben hat.

| Etappe | Ergebnis | Tor | Zustand |
| --- | --- | --- | --- |
| 0 Fundament | Claude Code kann Features bauen und selbst prüfen | siehe [0.0](specs/0.0-etappe-0.md) | läuft |
| 1 Kern | Ein privates Fest lässt sich vollständig organisieren | Ein echtes Fest ist damit gelaufen, siehe [1.0](specs/1.0-etappe-1.md) | Spezifikationen im Entwurf |
| 2 Nachfassen | Gastgeber weiss, wer fehlt, und erinnert mit wenigen Klicks | Bei einem zweiten Fest wurden fehlende Antworten so eingeholt | grob geplant |
| 3 Öffentlich | Fremde betreiben vite.in selbst, der Gratisdienst ist offen | Fremde Person installiert ohne Rückfrage, externe Sicherheitsprüfung bestanden | grob geplant |
| 4 Gemeinsam planen | Terminfindung und Mitbringliste | Noch offen, aus Rückmeldungen ableiten | Ideen |
| 5 Business | Firmen kaufen den Betrieb ein | Erste zahlende Firma | Ideen |

Nur die nächste Etappe wird im Detail spezifiziert. Was wir im Alltag lernen, ändert die späteren.

## 2 Nachfassen

| Paket | Fertig, wenn |
| --- | --- |
| Erwartete Gäste und persönliche Links | Ein Name genügt, Kontaktdaten sind nie nötig. Offene und persönliche Links gehen im selben Event |
| Liste «Noch keine Antwort» | Offene Gäste sind mit einem Klick gefiltert, der Wert aus `silence_means` ist berücksichtigt |
| Erinnern per WhatsApp | Der Chat öffnet sich mit fertigem Text, die Nummer wird nicht gespeichert |
| E-Mail-Bestätigung, Erinnerung, Änderungsmeldung | Versand nur an bestätigte Adressen, mit Abmeldung. Ohne SMTP bleibt alles andere benutzbar |
| Verlorener Gastgeberlink | Mit bestätigter E-Mail kommt ein neuer Link, der alte lässt sich widerrufen |
| Mitgastgeber | Eigener Link pro Person, einzeln widerrufbar |
| Event kopieren | Inhalte kommen mit, Gästedaten nicht |
| Schutz vor Missbrauch (B11, B12) | Limits pro Absender, Meldeknopf und Sperre sind getestet |

## 3 Öffentlich

| Paket | Fertig, wenn |
| --- | --- |
| Installationsanleitung | Eine fremde Person startet ohne Rückfrage |
| Images für AMD64 und ARM64, signierte Releases | Beide werden bei jedem Release getestet |
| Backup, Wiederherstellung, Update | Ein Test stellt ein Backup in der neuen Version wieder her |
| Speicher auf S3 | Bilder liegen wahlweise lokal oder auf S3, Löschung ist auf beiden getestet |
| Projektregeln | CLA, Verhaltenskodex, Sicherheitsmeldungen und Grenzen des Supports sind geklärt |
| Rechtliches | Datenschutztext und Umgang mit Gesundheitsangaben sind juristisch geprüft |
| Prüfung durch Fachperson | Kein Befund ab Schweregrad hoch ist offen |

Voraussetzung ist auch eine stabile Version 1.0 von Drizzle, siehe [0001](decisions/0001-technik.md).

## 4 Gemeinsam planen
Terminumfrage, Mitbringliste, freiwilliges Konto für mehrere Events, Dankesnachricht nach dem Fest. Kandidaten mit Vorbehalt: Fotoalbum und Kommentare, da beide Speicher, Moderation und Spam mit sich bringen.

## 5 Business
Organisation und Rollen, eigenes Branding mit Domain und Absender, Kontaktimport und Versand, Check-in per QR-Code, Schnittstelle und Webhooks, SSO und Zugriffsprotokoll, Auftragsverarbeitungsvertrag. Alles bleibt im selben offenen Repo.

## Was wir nicht bauen
Steht in [product.md](product.md).
