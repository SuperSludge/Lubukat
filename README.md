# Lubukat

**Medien entdecken aus dem Bestand der Bücherei Ludesch**

Lubukat ist eine Webanwendung, die Leser:innen ausgehend von einem ausgewählten Medium passende Empfehlungen aus dem Katalog ihrer Bücherei zeigt.

## Projektstatus

Der vollständige LITTERAre-Katalog wurde extrahiert: **7.571 von 7.571 Datensätzen**, 505 Katalogseiten, keine fehlgeschlagenen oder doppelt erfassten Datensätze. Die Daten liegen als Snapshot unter `data/catalog.json`.

Der erste End-to-End-PoC wird aufgebaut:

- [x] Vollständigen Katalog extrahieren und Medienarten klassifizieren
- [x] Bestehende Content-based-Empfehlungslogik entwickeln und testen
- [x] Architektur für mehrere Büchereien festlegen
- [x] D1-Schema, Worker-API und Angular-Oberfläche anlegen
- [x] Offline-Import mit vorberechneten Empfehlungen implementieren
- [ ] CI-Build für API und Frontend erfolgreich abschließen
- [ ] Cloudflare D1 anlegen und Katalog importieren
- [ ] API und Frontend deployen
- [ ] Empfehlungen mit echten Suchanfragen manuell bewerten

## Architektur

| Bereich | Technologie |
|---|---|
| Frontend | Angular |
| API | Cloudflare Workers + Hono |
| Datenbank | Cloudflare D1 (SQLite) |
| Katalogimport | Node.js, separat/offline |
| Katalogquelle | LITTERAre |

Details und Entscheidungen: [Architektur](docs/architecture.md). Lokales Setup und Import: [Development](docs/development.md).

## Mehrere Büchereien

Das Datenmodell unterstützt mehrere Büchereien von Anfang an. Jedes Medium und jede Empfehlung ist durch `library_id` eindeutig einer Bücherei zugeordnet. Die Quell-ID ist nur innerhalb einer Bücherei eindeutig.

Für den ersten PoC existiert ausschließlich:

- ID: `ludesch`
- Name: `Bücherei Ludesch`
- Katalogquelle: `litterare`

Die Angular-App übermittelt diese ID zentral; eine Bücherei-Auswahl ist noch nicht Teil des PoC.

## Empfehlungsprinzip

Die aktuelle Empfehlungslogik vergleicht Titel, Beschreibung, Schlagwörter, Systematik, Interessensgruppen und Mitwirkende. Die Medienart wird bereits berücksichtigt. Empfehlungen werden beim Offline-Import vorbereitet, damit der Worker nicht bei jeder Anfrage den gesamten Katalog verarbeiten muss.

Die fachliche Zielsetzung ist: **primär Empfehlungen derselben Medienart, ergänzend passende Medien anderer Arten.** Die konkrete Gewichtung wird nach manuellen Tests weiterentwickelt.

## Bewusste Grenzen der ersten Version

Noch nicht enthalten sind Login, Personalisierung, Ausleihhistorie und Live-Verfügbarkeit. LITTERAre-Zugangsdaten dürfen nicht im Frontend oder Repository liegen.
