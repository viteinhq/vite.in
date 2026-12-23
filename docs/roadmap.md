# Roadmap

**Stand:** 23.12.2026. Etappen haben keine Termine. Eine Etappe beginnt, wenn das Tor der vorherigen erreicht ist und Kim die Spezifikationen freigegeben hat.

| Etappe | Ergebnis | Tor | Zustand |
| --- | --- | --- | --- |
| 0 Fundament | Claude Code kann Features bauen und selbst prüfen | siehe [0.0](specs/0.0-etappe-0.md) | läuft |
| 1 Kern | Ein privates Fest lässt sich vollständig organisieren | Ein echtes Fest ist damit gelaufen, siehe [1.0](specs/1.0-etappe-1.md) | Spezifikationen im Entwurf |
| 2 Nachfassen | Gastgeber weiss, wer fehlt, und erinnert mit wenigen Klicks | Bei einem zweiten Fest wurden fehlende Antworten so eingeholt, siehe [2.0](specs/2.0-etappe-2.md) | Spezifikationen im Entwurf |
| 3 Öffentlich | Fremde betreiben vite.in selbst, der Gratisdienst ist offen | Fremde Person installiert ohne Rückfrage, externe Sicherheitsprüfung bestanden | grob geplant |
| 4 Gemeinsam planen | Terminfindung und Mitbringliste | Noch offen, aus Rückmeldungen ableiten | Ideen |
| 5 Business | Firmen kaufen den Betrieb ein | Erste zahlende Firma | Ideen |

Im Detail spezifiziert sind höchstens die nächsten zwei Etappen. Was wir im Alltag lernen, ändert die späteren. Vor dem Baubeginn wird jede Spezifikation nochmals mit dem tatsächlichen Code abgeglichen.

## 2 Nachfassen
Pakete, Reihenfolge und Tor stehen in [2.0](specs/2.0-etappe-2.md). Der Gruppenlink bleibt der Normalfall, eine Namensliste zeigt, wer fehlt. Persönliche Links und E-Mail ergänzen ihn.

## 3 Öffentlich

| Paket | Fertig, wenn |
| --- | --- |
| Installationsanleitung | Eine fremde Person startet ohne Rückfrage |
| Images für AMD64 und ARM64, signierte Releases | Beide werden bei jedem Release getestet |
| Backup, Wiederherstellung, Update | Ein Test stellt ein Backup in der neuen Version wieder her |
| Speicher auf S3 | Bilder liegen wahlweise lokal oder auf S3, Löschung ist auf beiden getestet |
| Schutz vor Missbrauch (B11, B12) | Limits pro Absender, Meldeknopf und Sperre sind getestet. `CREATE_CODE` aus 1.9 begrenzt bis dahin nur, wer Events erstellt, sofern er gesetzt ist |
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
