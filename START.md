# Start mit Claude Code

1. Neues, leeres Repo auf GitHub anlegen, klonen und den Inhalt dieses Ordners hineinkopieren, auch den versteckten Ordner `.claude`. Danach committen und einmalig auf `main` pushen. Ab dann nur noch Pull Requests.
2. `jq`, `pnpm`, Node 24 und Docker müssen installiert sein.
3. Claude Code im Repo starten und das Svelte-Plugin installieren: `/plugin marketplace add sveltejs/ai-tools`, danach das Plugin `svelte`.
4. Pro Paket eine frische Sitzung, in der Reihenfolge 0.1, 0.8, 0.3, 0.2, 0.4, 0.6, 0.5, 0.7.

**Auftrag zum Bauen**

> Setze docs/specs/0.1-repo-und-pruefungen.md um. Lies zuerst die Spezifikation und frag nach, was unklar ist. Belege am Ende jeden Punkt der Abnahme mit Befehl und Ausgabe.

**Auftrag zum Prüfen, in einer neuen Sitzung**

> Prüfe die Änderungen dieses Zweigs gegen docs/specs/0.1-repo-und-pruefungen.md. Ist jede Anforderung umgesetzt und jeder Abnahmepunkt getestet? Melde nur Lücken, die Richtigkeit oder Sicherheit betreffen, keine Stilfragen.

**Auftrag zur Sicherheitsprüfung, nochmals in einer neuen Sitzung**

> /security-review

Danach: «Vergleiche die Änderungen mit docs/sicherheit/bedrohungsmodell.md. Welcher Angriff ist nicht durch einen Test abgedeckt?»

Diese Datei nach dem Start löschen.
